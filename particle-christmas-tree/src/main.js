import './style.css';
import { SHAPES, COUNT, GESTURE } from './config.js';
import { XmasScene } from './scene.js';
import { GestureController } from './gestures.js';

// 界面：非全屏时左下说明框 + 底部控制胶囊常驻；全屏后按 H 隐藏所有界面，
// 退出全屏自动恢复常驻；手势识别时画面上不留任何参数文字。
const dom = {
  status: document.getElementById('info-status'),
  diag: document.getElementById('diag'),
  preview: document.getElementById('preview'),
  video: document.getElementById('video'),
  overlay: document.getElementById('overlay'),
  buttons: [...document.querySelectorAll('.shape')],
  btnFullscreen: document.getElementById('btn-fullscreen'),
  btnGesture: document.getElementById('btn-gesture'),
  btnUi: document.getElementById('btn-ui'),
};

let scene;
try {
  scene = new XmasScene(document.getElementById('scene'));
} catch (err) {
  if (dom.status) dom.status.textContent = `WebGL 不可用：${err.message}`;
  throw err;
}

let gestures;   // 先声明：setStatus / onDiagnostics 需要读它的运行态
let statusTimer = null;
/** 一次性提示，3.5s 自动清空；手势识别运行时一律不写，保持画面纯净 */
function setStatus(text) {
  clearTimeout(statusTimer);
  if (!dom.status) return;
  if (gestures && gestures.running) { dom.status.textContent = ''; return; }
  dom.status.textContent = text || '';
  if (text) statusTimer = setTimeout(() => { dom.status.textContent = ''; }, 3500);
}

function setShape(name) {
  if (!SHAPES.includes(name)) return;
  const changed = scene.particles.setShape(name);
  dom.buttons.forEach((b) => b.classList.toggle('active', b.dataset.shape === name));
  return changed;
}

// 非全屏时说明框与控制胶囊恒常驻：body.info-show 初始化后保持不变。
// 隐藏入口是全屏后按 H：用 body.clean 的 !important 盖过 info-show，一次隐藏全部 UI。
let immersiveFallback = false;
document.body.classList.add('info-show');
function immersiveActive() { return !!document.fullscreenElement || immersiveFallback; }
function toggleHideUI() {
  if (!immersiveActive()) return;   // 非全屏：胶囊始终常驻，H 不生效
  document.body.classList.toggle('clean');
}
function restoreUI() { document.body.classList.remove('clean'); }
// 触屏设备没有 H 键：右下角小圆点也能隐藏 / 恢复界面，且恢复时清掉沉浸降级标记
function toggleUI() {
  if (document.body.classList.contains('clean')) {
    immersiveFallback = false;
    restoreUI();
  } else {
    document.body.classList.add('clean');
  }
}

// 诊断面板：默认隐藏；?diag=1 只在未开启手势时显示链路状态，开启手势后一律隐藏，保持画面纯净
const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();
let diagForced = params.get('diag') === '1';
let showDiag = diagForced || params.get('debug') === '1';
if (diagForced) document.body.classList.add('diag-on');
let lastJudgement = '（等待识别帧）';
function setDiag(on) {
  showDiag = !!on && !gestures?.running;
  dom.diag.hidden = !showDiag;
  if (!showDiag) dom.diag.textContent = '';
}
/** 链路每一步的计数：即使 Worker 没有回传，也能看出卡在摄像头 / 采集 / 发送 / 识别哪一段 */
function linkDiag() {
  const s = gestures?.stats || {};
  const v = dom.video;
  return [
    `LINK secure ${window.isSecureContext ? 1 : 0}  ios ${gestures?.isIOS ? 1 : 0}  coarse ${window.matchMedia('(pointer: coarse)').matches ? 1 : 0}`,
    `cam ${v.readyState} ${v.videoWidth}x${v.videoHeight} paused ${v.paused ? 1 : 0}  gesture ${gestures?.running ? 'on' : 'off'}`,
    `path ${s.path || '-'}  ready ${gestures?.ready ? 1 : 0}  delegate ${s.delegate || '-'}`,
    `grab ${s.grab ?? 0}  sent ${s.sent ?? 0}  results ${s.results ?? 0}  hands ${s.hands ?? 0}  err ${s.errors ?? 0}`,
    `lastGesture ${s.lastGesture || '-'}  lastErr ${s.lastError || '-'}`,
  ].join('\n');
}
function paintDiag() {
  if (!showDiag || gestures?.running) return;
  dom.diag.textContent = `${linkDiag()}\n${lastJudgement}`;
}
setDiag(showDiag);
setInterval(paintDiag, 400);
function onDiagnostics(i) {
  if (!showDiag || (gestures && gestures.running)) return;
  lastJudgement = [
    `gesture ${i.gesture.padEnd(6)}  confirm ${gestures.sm.frames}/${GESTURE.confirmFrames}`,
    `tipPalm ${i.tipPalm.map((v) => v.toFixed(2)).join(' ')}   ext ${i.extended}  avg ${i.avgTip.toFixed(2)}`,
    `pinch ${i.pinchDist.toFixed(2)}  front ${i.front.toFixed(3)}  vSpread ${i.vSpread.toFixed(2)}`,
    `heart CROSS ${i.thumbIndexCross ? 'Y' : 'N'} ok ${i.crossOK ? 'Y' : 'N'}  xFront ${i.crossFront === null ? '—' : i.crossFront.toFixed(2)}(>${GESTURE.crossFront}) xGap ${i.crossTipGap.toFixed(2)}(>${GESTURE.crossTipGap}) alt ${i.crossAlt ? 'Y' : 'N'}`,
    `      close ${i.pinchClose ? 'Y' : 'N'} ahead ${i.frontAhead ? 'Y' : 'N'}(>${i.frontMin.toFixed(2)}) lead ${i.indexLead ? 'Y' : 'N'} fold ${i.othersFolded}/3`,
    `W ${i.palmWidth.toFixed(3)}  palmX ${i.palmX.toFixed(2)}  zoom ${i.zoom.toFixed(2)}`,
  ].join('\n');
  paintDiag();
}

gestures = new GestureController({
  scene,
  onShape: (name) => setShape(name),
  onStatus: setStatus,
  onRunningChange: (on) => {
    dom.btnGesture.textContent = on ? '关闭手势' : '开启手势';
    dom.btnGesture.classList.toggle('on', on);
    if (on) {
      // 手势识别时画面纯净：诊断参数、状态文字全清，?diag=1 也不例外
      setDiag(false);
      clearTimeout(statusTimer);
      dom.status.textContent = '';
    } else if (diagForced) {
      setDiag(true);   // 关闭手势后，排障地址恢复链路状态显示
    }
  },
  onDiagnostics,
  dom,
});

function toggleGesture() { if (gestures.running) gestures.stop(); else gestures.start(); }

// 全屏显示：F 键 / 胶囊按钮；进入全屏时把缩放拉回适配视图。
// 无头/受限浏览器不给 fullscreen 权限时降级为「纯画布沉浸视图」，保证按键仍有实际作用。
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await document.documentElement.requestFullscreen();
    scene.resetZoom();
  } catch (err) {
    immersiveFallback = !immersiveFallback;
    document.body.classList.toggle('clean', immersiveFallback);
    setStatus(immersiveFallback
      ? `沉浸视图（浏览器未授予全屏权限：${err.message}）· 按 F 返回`
      : '已退出沉浸视图 · 按 F 再次全屏');
  }
}
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) {
    immersiveFallback = false;
    restoreUI();          // 进入全屏时界面仍显示，按 H 才隐藏
    return;
  }
  // 退出全屏后所有胶囊恢复常驻，清掉全屏期间 H 的隐藏
  immersiveFallback = false;
  restoreUI();
});

dom.buttons.forEach((b) => b.addEventListener('click', () => {
  gestures.sm.reset();
  setShape(b.dataset.shape);
}));
dom.btnFullscreen.addEventListener('click', toggleFullscreen);
dom.btnGesture.addEventListener('click', toggleGesture);
dom.btnUi?.addEventListener('click', toggleUI);
setShape('tree');

// 页面稳定后在后台把手势模型备好（不申请摄像头），点「开启手势」即可秒开。
// 省流量模式或 2G 网络下不主动下载这 22MB，等真正点按钮时再加载。
function preloadGestureModel() {
  const conn = navigator.connection;
  if (conn?.saveData || /2g$/.test(conn?.effectiveType || '')) return;
  gestures.preload();
}
// 渲染循环一直在跑，空闲回调可能排不上，给 3 秒超时兜底
const idle = (fn) => (window.requestIdleCallback
  ? window.requestIdleCallback(fn, { timeout: 3000 })
  : setTimeout(fn, 1));
const schedulePreload = () => setTimeout(() => idle(preloadGestureModel), 2500);
if (document.readyState === 'complete') schedulePreload();
else window.addEventListener('load', schedulePreload, { once: true });

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '4') { gestures.sm.reset(); setShape(SHAPES[Number(k) - 1]); return; }
  if (k === 'h') { toggleHideUI(); return; }
  if (k === 'c') { toggleGesture(); return; }
  if (k === 'd') { if (gestures.running) return; setDiag(!showDiag); return; }
  if (k === 'f') { toggleFullscreen(); return; }
});

// 调试句柄：形态、画质感知、渲染信息
window.particleTree = {
  shapes: SHAPES,
  setShape: (name) => setShape(name),
  getShape: () => scene.particles.shape,
  startGesture: () => gestures.start(),
  stopGesture: () => gestures.stop(),
  injectLandmarks: (lms, aspect) => gestures.injectLandmarks(lms, aspect),
  setRotation: (v) => scene.setRotationInput(v),   // 手掌左右偏移 swing[-1,1]
  setSwing: (v) => scene.setRotationInput(v),
  setZoom: (v) => scene.setZoom(v),
  // 手势运行时默认不显示参数；真机调阈值可在 console 强制打开诊断
  setDiag: (on) => { diagForced = !!on; setDiag(!!on); },
  setClean: (on) => { if (immersiveActive()) document.body.classList.toggle('clean', !!on); },
  // 诊断：读若干粒子的实时坐标，用于验证星云目标刚性旋转等形态运动
  samplePositions: (ids) => ids.map((i) => {
    const a = scene.particles.posAttr.array;
    return [+a[i * 3].toFixed(3), +a[i * 3 + 1].toFixed(3), +a[i * 3 + 2].toFixed(3)];
  }),
  getInfo: () => ({
    shape: scene.particles.shape,
    weights: { ...scene.particles.weights },
    count: COUNT,
    drawCalls: scene.renderer.info.render.calls,
    bloom: !!scene.composer,
    fps: scene.fps,
    renderScale: scene.renderScale,
    zoom: +scene.zoom.toFixed(3),
    targetZoom: +scene.targetZoom.toFixed(3),
    zoomLimit: +scene._zoomLimit().toFixed(3),
    fullscreen: !!document.fullscreenElement,
    rotation: +scene.rotation.toFixed(3),
    facing: +scene.group.rotation.y.toFixed(4),   // 爱心形态应恒为 0（正面正对屏幕）
    spin: +scene.particles.spin.toFixed(3),
    swing: +scene.swing.toFixed(3),
    rates: { spin: +scene.rates.spin.toFixed(3), nebula: +scene.rates.nebula.toFixed(3), heart: +scene.rates.heart.toFixed(3) },
    heartPhase: +scene.particles.heartPhase.toFixed(3),
    fireworks: scene.particles.fireworkStats(),
    motion: scene.particles.motionScale,         // reduced-motion 下为 0
    gesture: gestures.running ? 'running' : 'off',
    // 真机排查用：HTTPS / 模型就绪 / 摄像头帧尺寸，只在 console 里读，不显示在画面上
    camera: {
      secure: window.isSecureContext,
      ready: !!gestures.ready,
      videoReady: dom.video.readyState,
      width: dom.video.videoWidth,
      height: dom.video.videoHeight,
      touch: window.matchMedia('(pointer: coarse)').matches,
    },
    infoShow: document.body.classList.contains('info-show'),   // 非全屏恒 true
    clean: document.body.classList.contains('clean'),
    immersiveFallback,
    diag: showDiag,
    diagStats: { ...gestures.stats },
  }),
};

window.addEventListener('pagehide', () => { gestures.dispose(); scene.dispose(); });
