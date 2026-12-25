// 主线程：摄像头权限、离线资源预检、module Worker 帧泵、连续量平滑、失败兜底。
import { GESTURE } from './config.js';
import { OneEuro, deadZone } from './one-euro.js';
import { analyze, GestureStateMachine } from './gesture-state.js';

// 触屏设备（含 iPhone / iPad）走移动端节奏：CPU 推理更慢、wasm 首次编译更久。
// iOS 判定只用于摄像头约束与播放策略，其余一律用特性检测。
const COARSE = window.matchMedia('(pointer: coarse)').matches;
const IS_IOS = /iP(hone|ad|od)/.test(navigator.platform || '')
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const MOBILE = COARSE || IS_IOS;

const FRAME_INTERVAL = MOBILE ? 66 : 25;   // 移动端 ~15fps 上限，busy 仍按 Worker 回传限速
const INIT_TIMEOUT = MOBILE ? 30000 : 12000;   // 模型 + wasm 约 22MB，手机弱网首次加载给足 30s
const STALE_MS = MOBILE ? 10000 : 6000;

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
    this._assets = null;
    this.isIOS = IS_IOS;
    // 链路计数：真机排障时由 ?diag=1 浮层读取，正常运行时不显示任何文字
    this.stats = {
      grab: 0, sent: 0, results: 0, hands: 0, errors: 0,
      lastError: '', delegate: '', path: '', lastGesture: '—', lastInfo: null,
    };
    // 离线资源预检在页面加载时就异步做掉，点击「开启手势」时只读缓存结果。
    // iOS Safari 要求 getUserMedia 是用户手势后的第一个异步调用，前面不能挂 await。
    this._checkAssets().then(() => { this._assets = 'ok'; }).catch(() => { this._assets = 'missing'; });
    this._onVis = () => {
      if (document.hidden) { this.busy = false; return; }
      // iOS 切后台会暂停 video 并中断流，回前台要重新 play 且重置无响应计时
      if (this.running && this.dom.video.paused) {
        this.dom.video.play().catch(() => {});
        this.lastResultAt = performance.now();
      }
    };
    document.addEventListener('visibilitychange', this._onVis);
  }

  async _checkAssets() {
    for (const p of ['/mediapipe/wasm/vision_wasm_internal.js', '/mediapipe/wasm/vision_wasm_internal.wasm', '/models/hand_landmarker.task']) {
      const r = await fetch(p, { method: 'HEAD' }).catch(() => null);
      if (!r || !r.ok) throw new Error(`离线资源缺失：${p}`);
    }
  }

  /** 摄像头约束按 iOS Safari 的兼容性逐级降级；权限/设备类错误不重试（避免二次弹窗被拒） */
  async _openCamera() {
    const attempts = IS_IOS
      ? [
        { video: { facingMode: 'user', width: { max: 1280 }, height: { max: 720 } }, audio: false },
        { video: { facingMode: 'user' }, audio: false },
        { video: true, audio: false },
      ]
      : [{ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false }];
    let last;
    for (const constraints of attempts) {
      try { return await navigator.mediaDevices.getUserMedia(constraints); }
      catch (err) {
        last = err;
        if (['NotAllowedError', 'SecurityError', 'NotFoundError', 'NotReadableError', 'AbortError'].includes(err.name)) break;
      }
    }
    throw last;
  }

  /** 把摄像头帧画进 canvas 读出像素，buffer 复制一份以便 transfer 给 Worker */
  _readPixels() {
    const v = this.dom.video;
    const w = v.videoWidth || 640, h = v.videoHeight || 480;
    const scale = Math.min(1, 480 / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    const c = this._grabCanvas || (this._grabCanvas = document.createElement('canvas'));
    if (c.width !== cw) c.width = cw;
    if (c.height !== ch) c.height = ch;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, cw, ch);
    const pixels = ctx.getImageData(0, 0, cw, ch).data.slice().buffer;
    return { pixels, width: cw, height: ch, aspect: cw / ch };
  }

  /** iOS Safari 的 createImageBitmap(video) 可能返回空帧，且 Worker 里的 OffscreenCanvas 2D
   *  未必可用；iOS 一律走像素路径，绕开 ImageBitmap / OffscreenCanvas 整条链路。 */
  async _grabFrame() {
    if (IS_IOS) { this.stats.grab++; return this._readPixels(); }
    try {
      const b = await createImageBitmap(this.dom.video);
      this.stats.grab++;
      return b;
    } catch {}
    const px = this._readPixels();
    this.stats.grab++;
    return px;
  }

  async start() {
    if (this.running) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this.onStatus('摄像头需要 https 安全上下文（手机请访问线上地址）'); return;
    }
    if (this._assets === 'missing') { this.onStatus('离线资源缺失 · 请检查 /mediapipe 与 /models'); return; }

    this.preload();   // 页面空闲时通常已预加载好；这里幂等，且不占用用户激活链

    // iOS Safari：getUserMedia 必须是用户点击后的第一个异步调用，前面不能挂任何 await，
    // 否则用户激活失效，直接 NotAllowedError / 静默无权限弹窗。
    try {
      this.stream = await this._openCamera();
    } catch (err) {
      const map = {
        NotAllowedError: '摄像头权限被拒绝 · 请点地址栏的「AA / 锁」放行后重新点开启手势',
        NotFoundError: '未找到摄像头 · 可继续用胶囊按钮切换形态',
        NotReadableError: '摄像头被其他程序占用 · 关闭后重试',
        OverconstrainedError: '没有满足约束的摄像头',
        SecurityError: '请在 https 页面打开（手机用线上地址）',
      };
      this.onStatus(map[err.name] || `摄像头不可用：${err.name}`);
      return;
    }
    const v = this.dom.video;
    v.srcObject = this.stream;
    this.dom.preview.hidden = false;   // 先可见再 play：iOS 上不可见的 video 会被暂停
    // play() 紧跟 srcObject，不插其它 await；autoplay / muted / playsinline 属性兜底
    try { await v.play(); } catch (err) {
      this.stats.lastError = `play: ${err.name} ${err.message}`;
      // iOS 上 muted + playsinline 的 autoplay 通常仍会生效，补一次 play 并留下诊断
      try { await v.play(); } catch {}
    }
    this.running = true;
    this.stats = {
      ...this.stats, grab: 0, sent: 0, results: 0, hands: 0, errors: 0,
      lastError: v.paused ? `play: video paused (readyState ${v.readyState})` : this.stats.lastError,
      lastGesture: '—', lastInfo: null,
    };
    this.lastResultAt = performance.now();
    this.onRunningChange(true);
    if (!this.ready) this.onStatus('手势模型加载中…');

    if (!this.ready) {
      this._initTimer = setTimeout(() => {
        if (this.running && !this.ready) this._fail('手势模型加载超时 · 可用底部按钮切换形态');
      }, INIT_TIMEOUT);
    }
    // iOS 模型已在后台就绪就直接起帧泵；还没好时由 _initMainThread 自动启动
    if (IS_IOS) { if (this.ready) this._pumpMain(); return; }
    // 桌面：点击时才建 Worker，避免 GPU 上下文长期空闲后首帧失效
    try {
      this.worker = new Worker('/hand-worker.js', { type: 'module' });
      this.worker.onmessage = (e) => this._onWorker(e.data);
      this.worker.onerror = (e) => this._fail(`Worker 异常：${e.message || 'unknown'}`);
      this.worker.postMessage({ type: 'init', ios: false });
      this.stats.path = 'worker';
      this._pump();
    } catch (err) {
      this._fail(`Worker 初始化失败：${err.message}`);
    }
  }

  /** iOS：页面空闲时把 wasm 与模型备好（不申请摄像头、不弹权限），点「开启手势」即可秒开 */
  preload() {
    if (!IS_IOS || this.landmarker || this._loading) return;
    this._loading = true;
    this.ready = false;
    this.stats.path = 'main';
    this._initMainThread().catch((err) => this._fail(`手势模型加载失败：${err.message}`));
  }

  /** iOS：主线程加载 MediaPipe，直接把 <video> 交给 detectForVideo */
  async _initMainThread() {
    // 用变量路径避免打包器把 public 里的本地副本当成模块依赖去解析
    const bundleUrl = `${location.origin}/mediapipe/vision_bundle.mjs`;
    const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ bundleUrl);
    const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    this.landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO', numHands: 1,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
    this.ready = true;
    this._loading = false;
    this.stats.delegate = 'CPU(main)';
    clearTimeout(this._initTimer);
    this.lastResultAt = performance.now();
    if (this.running) this._pumpMain();
  }

  /** 首帧要给 wasm / GPU 预热留时间，之后按正常无响应阈值判断 */
  _stale(now) {
    if (!this.ready) return false;
    return now - this.lastResultAt > STALE_MS * (this.stats.results === 0 ? 3 : 1);
  }

  /** iOS 主线程帧泵：推理与渲染同线程，用移动端帧间隔限制占用 */
  _pumpMain() {
    if (!this.running) return;
    const now = performance.now();
    const v = this.dom.video;
    if (this.ready && !this.busy && !document.hidden && now - this.lastFrameAt >= FRAME_INTERVAL
        && v.readyState >= 2) {
      this.lastFrameAt = now;
      this.busy = true;
      try {
        const ts = now > (this._lastTs || 0) ? now : this._lastTs + 1;
        this._lastTs = ts;
        const res = this.landmarker.detectForVideo(v, ts);
        this.stats.grab++;
        this.stats.sent++;
        this._onWorker({
          type: 'result', landmarks: res.landmarks?.[0] || [], ts,
          aspect: (v.videoWidth || 640) / (v.videoHeight || 480),
        });
      } catch (err) {
        this.stats.errors++;
        this.stats.lastError = `main: ${err.message}`;
        this.busy = false;
      }
    }
    if (this._stale(now)) this._fail('识别长时间无响应 · 已降级为手动切换');
    this._raf = requestAnimationFrame(() => this._pumpMain());
  }

  _fail(msg) {
    this.errors++;
    this._loading = false;
    cancelAnimationFrame(this._raf);
    this.stats.lastError = `fail: ${msg}${this.stats.lastError ? ` | ${this.stats.lastError}` : ''}`;
    try { this.worker?.terminate(); } catch {}
    this.worker = null;
    try { this.landmarker?.close(); } catch {}
    this.landmarker = null;
    // 识别已不可用：释放摄像头设备，避免预览继续跑占用 track
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.dom.video.srcObject = null;
    this.dom.preview.hidden = true;
    const wasRunning = this.running;
    this.ready = false;
    this.running = false;
    // 后台预加载失败只记进诊断，不打扰用户；下次点「开启手势」会自动重试
    if (wasRunning) {
      // 先切回「未运行」再报错，否则 setStatus 会把手势运行态的提示全部吞掉
      this.onRunningChange(false);
      this.onStatus(msg);
    }
  }

  _onWorker(msg) {
    if (!msg) return;
    if (msg.type === 'ready') {
      this.ready = true;
      this._loading = false;
      this.stats.delegate = msg.delegate || '?';
      clearTimeout(this._initTimer);
      // 无响应计时从「模型就绪」起算，避免页面已运行一段时间后开摄像头被首帧误判为超时。
      this.lastResultAt = performance.now();
      return;
    }
    if (msg.type === 'error') {
      this.errors++;
      this.stats.errors++;
      this.stats.lastError = `worker: ${msg.message}`;
      if (this.errors >= 5) this._fail('识别连续报错 · 已降级为手动切换');
      else this.onStatus(`识别异常（${this.errors}/5）：${msg.message}`);
      this.busy = false;
      return;
    }
    if (msg.type !== 'result') return;
    this.busy = false;
    this.lastResultAt = performance.now();
    this.stats.results++;
    // x 归一化到图像宽、y 归一化到图像高，用长宽比校正到同一尺度再算距离
    const vw = this.dom.video.videoWidth || 640, vh = this.dom.video.videoHeight || 480;
    const info = analyze(msg.landmarks, Number.isFinite(msg.aspect) ? msg.aspect : vw / vh);
    if (!info) { this._lost(); return; }
    this.stats.hands++;
    this.stats.lastGesture = info.gesture;
    this.stats.lastInfo = info;
    this.onDiagnostics(info);

    const now = performance.now();
    this.lastHandAt = now;
    // 识别过程中不往画面写任何参数文字（确认帧数等只在诊断面板/console 里看）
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
      this._grabFrame().then((frame) => {
        if (!this.worker) { frame?.bitmap?.close?.(); this.busy = false; return; }
        try {
          if (frame.pixels) {
            this.worker.postMessage({ type: 'frame', pixels: frame.pixels,
              width: frame.width, height: frame.height, aspect: frame.aspect, ts: now },
              [frame.pixels]);
          } else {
            this.worker.postMessage({ type: 'frame', bitmap: frame, ts: now,
              aspect: frame.width / frame.height }, [frame]);
          }
          this.stats.sent++;
        } catch (err) {
          this.stats.lastError = `post: ${err.name} ${err.message}`;
          frame?.bitmap?.close?.();
          this.busy = false;
        }
      }).catch((err) => {
        this.stats.lastError = `grab: ${err?.name || ''} ${err?.message || err}`;
        this.busy = false;
      });
    }
    if (this._stale(now)) this._fail('识别长时间无响应 · 已降级为手动切换');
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

  /** 关闭手势：iOS 主线程模型留在内存，桌面 Worker 释放掉，摄像头一律释放 */
  stop() {
    this.running = false;
    clearTimeout(this._initTimer);
    cancelAnimationFrame(this._raf);
    this.busy = false;
    const hadWorker = !!this.worker;
    try { this.worker?.postMessage({ type: 'close' }); this.worker?.terminate(); } catch {}
    this.worker = null;
    if (hadWorker) this.ready = false;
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
    try { this.worker?.postMessage({ type: 'close' }); this.worker?.terminate(); } catch {}
    this.worker = null;
    try { this.landmarker?.close(); } catch {}
    this.landmarker = null;
    document.removeEventListener('visibilitychange', this._onVis);
  }
}
