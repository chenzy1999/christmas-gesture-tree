// MediaPipe HandLandmarker 跑在 module Worker 里，识别不阻塞 three.js 渲染线程。
// wasm 与 vision_bundle.mjs 全部来自 /public 本地副本，断网可跑。
const MP_BASE = '/mediapipe';
const MODEL = '/models/hand_landmarker.task';

let landmarker = null;
let lastTs = -1;

async function init() {
  // tasks-vision 1.2.3 的 FilesetResolver 靠经典脚本注入把 ModuleFactory 挂到 self，
  // 在 module Worker 里 importScripts 不可用，会报 "ModuleFactory not set."。
  // 先手工把 wasm loader 在全局作用域求值一遍，再给 importScripts 一个空实现。
  const loader = await fetch(`${MP_BASE}/wasm/vision_wasm_internal.js`);
  if (!loader.ok) throw new Error(`wasm loader 加载失败: ${loader.status}`);
  (0, eval)(await loader.text());
  if (typeof self.ModuleFactory !== 'function') throw new Error('wasm ModuleFactory 未就绪');
  if (typeof self.importScripts !== 'function') self.importScripts = () => {};

  const { FilesetResolver, HandLandmarker } = await import(`${MP_BASE}/vision_bundle.mjs`);
  const vision = await FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
  const base = {
    baseOptions: { modelAssetPath: MODEL },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };
  try {
    landmarker = await HandLandmarker.createFromOptions(vision, {
      ...base, baseOptions: { ...base.baseOptions, delegate: 'GPU' },
    });
    self.postMessage({ type: 'ready', delegate: 'GPU' });
  } catch {
    landmarker = await HandLandmarker.createFromOptions(vision, {
      ...base, baseOptions: { ...base.baseOptions, delegate: 'CPU' },
    });
    self.postMessage({ type: 'ready', delegate: 'CPU' });
  }
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.type === 'init') {
    try { await init(); }
    catch (err) { self.postMessage({ type: 'error', message: String(err?.message || err) }); }
    return;
  }
  if (msg.type === 'close') {
    try { landmarker?.close(); } catch {}
    landmarker = null;
    self.postMessage({ type: 'closed' });
    return;
  }
  if (msg.type !== 'frame' || !landmarker) {
    msg.bitmap?.close();
    return;
  }
  const { bitmap, ts } = msg;
  try {
    const safeTs = ts > lastTs ? ts : lastTs + 1;
    lastTs = safeTs;
    const res = landmarker.detectForVideo(bitmap, safeTs);
    self.postMessage({
      type: 'result',
      landmarks: res.landmarks?.[0] || [],
      ts: safeTs,
    });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message || err) });
  } finally {
    bitmap.close();
  }
};
