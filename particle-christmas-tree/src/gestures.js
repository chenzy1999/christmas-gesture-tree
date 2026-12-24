// 主线程：摄像头权限、离线资源预检、module Worker 帧泵、连续量平滑、失败兜底。
import { GESTURE } from './config.js';
import { OneEuro, deadZone } from './one-euro.js';
import { analyze, GestureStateMachine } from './gesture-state.js';

const FRAME_INTERVAL = 25;      // 推理上限 ~40fps（实际以 Worker 回传为准，busy 防堆积）
const INIT_TIMEOUT = 12000;
const STALE_MS = 6000;

export class GestureController {
  constructor({ scene, onShape, onStatus, onRunningChange, onDiagnostics, dom }) {
    this.scene = scene;
    this.onShape = onShape;
    this.onStatus = onStatus || (() => {});
    this.onRunningChange = onRunningChange || (() => {});
    this.onDiagnostics = onDiagnostics || (() => {});
    this.dom = dom;
    this.sm = new GestureStateMachine(onShape);
    this.filter = new OneEuro();
    this.running = false;
    this.busy = false;
    this.worker = null;
    this.stream = null;
    this.lastFrameAt = 0;
    this.lastResultAt = 0;
    this.lastHandAt = 0;
    this.errors = 0;
    this._onVis = () => { if (document.hidden) this.busy = false; };
    document.addEventListener('visibilitychange', this._onVis);
  }

  async _checkAssets() {
    for (const p of ['/mediapipe/wasm/vision_wasm_internal.js', '/mediapipe/wasm/vision_wasm_internal.wasm', '/models/hand_landmarker.task']) {
      const r = await fetch(p, { method: 'HEAD' }).catch(() => null);
      if (!r || !r.ok) throw new Error(`离线资源缺失：${p}`);
    }
  }

  async start() {
    if (this.running) return;
    if (!window.isSecureContext) { this.onStatus('摄像头需要 http://127.0.0.1 或 https 安全上下文'); return; }
    try { await this._checkAssets(); }
    catch (err) { this.onStatus(String(err.message)); return; }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false,
      });
    } catch (err) {
      const map = {
        NotAllowedError: '摄像头权限被拒绝 · 请在地址栏左侧放行，或用胶囊按钮切换形态',
        NotFoundError: '未找到摄像头 · 可继续用胶囊按钮切换形态',
        NotReadableError: '摄像头被其他程序占用 · 关闭后重试',
        OverconstrainedError: '没有满足约束的摄像头',
      };
      this.onStatus(map[err.name] || `摄像头不可用：${err.name}`);
      return;
    }
    const v = this.dom.video;
    v.srcObject = this.stream;
    this.dom.preview.hidden = false;
    try { await v.play(); } catch { this.onStatus('摄像头预览启动失败'); }
    this.running = true;
    this.lastResultAt = performance.now();
    this.onRunningChange(true);
    this.onStatus('手势模型加载中…');

    try {
      this.worker = new Worker('/hand-worker.js', { type: 'module' });
      this.worker.onmessage = (e) => this._onWorker(e.data);
      this.worker.onerror = (e) => this._fail(`Worker 异常：${e.message || 'unknown'}`);
      this.worker.postMessage({ type: 'init' });
      this._initTimer = setTimeout(() => {
        if (this.running && !this.ready) this._fail('手势模型加载超时 · 可用底部按钮切换形态');
      }, INIT_TIMEOUT);
      this._pump();
    } catch (err) {
      this._fail(`Worker 初始化失败：${err.message}`);
    }
  }

  _fail(msg) {
    this.errors++;
    try { this.worker?.terminate(); } catch {}
    this.worker = null;
    // 识别已不可用：释放摄像头设备，避免预览继续跑占用 track
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.dom.video.srcObject = null;
    this.dom.preview.hidden = true;
    this.ready = false;
    this.running = false;
    // 先切回「未运行」再报错，否则 setStatus 会把手势运行态的提示全部吞掉
    this.onRunningChange(false);
    this.onStatus(msg);
  }

  _onWorker(msg) {
    if (!msg) return;
    if (msg.type === 'ready') {
      this.ready = true;
      clearTimeout(this._initTimer);
      // 无响应计时必须从「模型就绪」起算：lastResultAt 初值为 0，而 performance.now()
      // 从页面加载起算，页面跑过 STALE_MS 后再开摄像头会在第一帧被误判为超时降级。
      this.lastResultAt = performance.now();
      return;
    }
    if (msg.type === 'error') {
      this.errors++;
      if (this.errors >= 5) this._fail('识别连续报错 · 已降级为手动切换');
      else this.onStatus(`识别异常（${this.errors}/5）：${msg.message}`);
      this.busy = false;
      return;
    }
    if (msg.type !== 'result') return;
    this.busy = false;
    this.lastResultAt = performance.now();
    // x 归一化到图像宽、y 归一化到图像高，用长宽比校正到同一尺度再算距离
    const vw = this.dom.video.videoWidth || 640, vh = this.dom.video.videoHeight || 480;
    const info = analyze(msg.landmarks, Number.isFinite(msg.aspect) ? msg.aspect : vw / vh);
    if (!info) { this._lost(); return; }
    this.onDiagnostics(info);

    const now = performance.now();
    this.lastHandAt = now;
    // 027：识别过程中不往画面写任何参数文字（确认帧数等只在诊断面板/console 里看）
    this.sm.push(info.gesture, now);

    // 左右移 → 旋转：One Euro 平滑 + 中心死区
    const dt = Math.max(1 / 120, Math.min(0.1, (now - (this._filterAt || now)) / 1000));
    this._filterAt = now;
    const fx = this.filter.filter(info.palmX - 0.5, dt);
    // 左右位置 → swing[-1,1]：左负右正，只调速率倍率不控方向（见 config.SWING）
    this.scene.setRotationInput(deadZone(fx * GESTURE.rotationGain, GESTURE.deadZone));
    // 靠近/远离 → 缩放（掌宽尺度无关性由归一化坐标保证）
    this.scene.setZoom(info.zoom);

    if (this.dom.overlay) this._drawSkeleton(msg.landmarks);
  }

  /** 调试/回归用：把一组 landmarks 当作一次识别结果送进链路（等价于 Worker 回传） */
  injectLandmarks(lms, aspect) {
    this._onWorker({ type: 'result', landmarks: lms, ts: performance.now(), aspect });
  }

  _lost() {
    const now = performance.now();
    if (now - this.lastHandAt < GESTURE.lostMs) return;
    this.sm.reset();
    this.filter.reset();
    this.scene.setRotationInput(0);
    this.scene.resetZoom();   // 手离开后缩放恢复默认
    this.lastHandAt = now;
    this.onStatus('未检测到手 · 把手放进画面，或按 1/2/3/4 切换形态');
  }

  _pump() {
    if (!this.running) return;
    const now = performance.now();
    if (this.ready && !this.busy && !document.hidden && now - this.lastFrameAt >= FRAME_INTERVAL
        && this.dom.video.readyState >= 2) {
      this.lastFrameAt = now;
      this.busy = true;
      createImageBitmap(this.dom.video).then((bitmap) => {
        if (!this.worker) { bitmap.close(); this.busy = false; return; }
        this.worker.postMessage({ type: 'frame', bitmap, ts: now }, [bitmap]);
      }).catch(() => { this.busy = false; });
    }
    if (this.ready && now - this.lastResultAt > STALE_MS) this._fail('识别长时间无响应 · 已降级为手动切换');
    this._raf = requestAnimationFrame(() => this._pump());
  }

  _drawSkeleton(lms) {
    const c = this.dom.overlay, ctx = this._ctx || (this._ctx = c.getContext('2d'));
    const w = c.width = this.dom.preview.clientWidth * devicePixelRatio;
    const h = c.height = this.dom.preview.clientHeight * devicePixelRatio;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,196,92,.55)'; ctx.lineWidth = 1.4 * devicePixelRatio;
    const LINKS = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[0,17]];
    for (const chain of LINKS) {
      ctx.beginPath();
      chain.forEach((i, k) => { const p = lms[i]; if (!p) return; k ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h); });
      ctx.stroke();
    }
  }

  stop() {
    this.running = false; this.ready = false;
    clearTimeout(this._initTimer);
    cancelAnimationFrame(this._raf);
    try { this.worker?.postMessage({ type: 'close' }); this.worker?.terminate(); } catch {}
    this.worker = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.dom.video.srcObject = null;
    this.dom.preview.hidden = true;
    this.filter.reset(); this.sm.reset();
    this.scene.setRotationInput(0); this.scene.resetZoom();
    this.onRunningChange(false);
    this.onStatus('手势已关闭 · 按 1/2/3/4 切换形态');
  }

  dispose() {
    this.stop();
    document.removeEventListener('visibilitychange', this._onVis);
  }
}
