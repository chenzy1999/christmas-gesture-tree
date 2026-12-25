// MediaPipe HandLandmarker 跑在 module Worker 里，识别不阻塞 three.js 渲染线程。
// wasm 与 vision_bundle.mjs 全部来自 /public 本地副本，断网可跑。
const MP_BASE = '/mediapipe';
const MODEL = '/models/hand_landmarker.task';

let landmarker = null;
let lastTs = -1;
let iosMode = false;

async function init(ios) {
  iosMode = !!ios;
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
    // 略低于默认 0.5：暗光、手离得远时更容易检出并保持跟踪，误检由连续帧确认兜住
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  };
  // iOS Safari 的 Worker 里 GPU delegate 需要 OffscreenCanvas WebGL，支持不稳定；
  // 直接用 CPU delegate，wasm 吃像素数据，不碰 WebGL / OffscreenCanvas。
  if (!iosMode) {
    try {
      landmarker = await HandLandmarker.createFromOptions(vision, {
        ...base, baseOptions: { ...base.baseOptions, delegate: 'GPU' },
      });
      self.postMessage({ type: 'ready', delegate: 'GPU' });
      return;
    } catch {}
  }
  landmarker = await HandLandmarker.createFromOptions(vision, {
    ...base, baseOptions: { ...base.baseOptions, delegate: 'CPU' },
  });
  self.postMessage({ type: 'ready', delegate: 'CPU' });
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.type === 'init') {
    try { await init(msg.ios); }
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
  const { bitmap, pixels, width, height, ts } = msg;
  try {
    const safeTs = ts > lastTs ? ts : lastTs + 1;
    lastTs = safeTs;
    // 像素输入用真正的 ImageData：tasks-vision 的 WebGL 预处理会把它当 TexImageSource
    // 传给 texImage2D，普通 {data,width,height} 对象会 overload resolution failed。
    const data = pixels ? new Uint8ClampedArray(pixels) : null;
    const source = pixels
      ? (typeof ImageData !== 'undefined'
        ? new ImageData(data, width, height)
        : { data, width, height })
      : bitmap;
    const res = landmarker.detectForVideo(source, safeTs);
    self.postMessage({
      type: 'result',
      landmarks: res.landmarks?.[0] || [],
      ts: safeTs,
      aspect: pixels ? width / height : bitmap.width / bitmap.height,   // 竖屏摄像头流下用真实帧比例校正 x/y 尺度
    });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message || err) });
  } finally {
    bitmap?.close();
  }
};
