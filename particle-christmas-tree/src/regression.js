// 合成 landmarks 回归（不参与主流程）：浏览器里执行
//   (await import('/src/regression.js')).run()
// 校验六组手型分类与四形态映射、拇指食指交错主判据只命中照片手型、
// 握拳/比心互斥、V 字与露掌心互斥、比心可替代理由、连续帧确认（读 config）、
// 冷却（读 config）、One Euro + 死区、丢手缩放回中。
import { analyze, GestureStateMachine } from './gesture-state.js';
import { GestureController } from './gestures.js';
import { OneEuro, deadZone } from './one-euro.js';
import { GESTURE } from './config.js';

/** 归一化坐标构造一只手；wrist(0) 在下、指尖朝上，palmWidth ≈ 0.18 */
export function hand(kind) {
  const l = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.7, z: 0 }));
  const set = (i, x, y) => { l[i] = { x, y, z: 0 }; };
  set(0, 0.50, 0.85);              // wrist
  set(1, 0.44, 0.79); set(2, 0.41, 0.74); set(3, 0.40, 0.70);
  set(5, 0.44, 0.65); set(6, 0.44, 0.55); set(7, 0.43, 0.46);
  set(9, 0.50, 0.62); set(10, 0.50, 0.53); set(11, 0.50, 0.43);
  set(13, 0.56, 0.65); set(14, 0.56, 0.55); set(15, 0.57, 0.46);
  set(17, 0.62, 0.68); set(18, 0.62, 0.58); set(19, 0.64, 0.50);
  if (kind === 'open') {
    // 露出掌心：四指全伸
    set(4, 0.36, 0.58);
    set(8, 0.42, 0.30); set(12, 0.50, 0.27); set(16, 0.58, 0.30); set(20, 0.65, 0.34);
  } else if (kind === 'fist') {
    // 握拳时拇指搭在食指上：距离判据会命中，必须靠「相扣点在掌心前方的下限」挡掉比心
    set(4, 0.47, 0.695);
    set(8, 0.46, 0.70); set(12, 0.50, 0.71); set(16, 0.55, 0.71); set(20, 0.60, 0.72);
  } else if (kind === 'heart') {
    // 韩式手指心：拇指食指交叉相扣、食指翘起，中/无名/小指收拢（不是 OK 圈）
    set(4, 0.455, 0.455); set(8, 0.43, 0.44);
    set(12, 0.51, 0.70); set(16, 0.56, 0.71); set(20, 0.61, 0.72);
  } else if (kind === 'heart-loose') {
    // 真机变体：食指半翘（不满足 indexLead），靠「其余三指收拢 + 相扣点靠前」的可替代理由命中
    set(4, 0.47, 0.55); set(8, 0.45, 0.55);
    set(12, 0.51, 0.70); set(16, 0.56, 0.71); set(20, 0.61, 0.72);
  } else if (kind === 'heart-cross') {
    // 用户照片主形态：拇指与食指在掌心前方交叉成 X、两指尖分开，其余三指收拢
    set(2, 0.55, 0.60); set(3, 0.46, 0.45); set(4, 0.38, 0.30);   // 拇指：左上尖 → 右下根
    set(5, 0.44, 0.65); set(6, 0.48, 0.55); set(7, 0.55, 0.42); set(8, 0.64, 0.28); // 食指：右上尖 → 左下根
    set(12, 0.51, 0.70); set(16, 0.56, 0.71); set(20, 0.61, 0.72);
  } else if (kind === 'v') {
    // V 字 / 剪刀手：食中指伸展并张开，无名小指收拢，拇指压在收拢指上
    set(4, 0.55, 0.72);
    set(8, 0.34, 0.28); set(12, 0.62, 0.28);
    set(16, 0.57, 0.70); set(20, 0.61, 0.72);
  }
  return l;
}

export function run() {
  const cls = {};
  for (const k of ['open', 'fist', 'v', 'heart', 'heart-loose', 'heart-cross']) {
    const a = analyze(hand(k));
    cls[k] = { gesture: a.gesture, pinchDist: +a.pinchDist.toFixed(3),
      front: +a.front.toFixed(3), vSpread: +a.vSpread.toFixed(3),
      avgTip: +a.avgTip.toFixed(3), tipPalm: a.tipPalm,
      indexLead: a.indexLead, othersFolded: a.othersFolded,
      cross: a.thumbIndexCross, crossAlt: a.crossAlt, crossFront: a.crossFront,
      crossTipGap: a.crossTipGap, crossOK: a.crossOK, pinchOK: a.pinchOK,
      W: +a.palmWidth.toFixed(3), extended: a.extended, others: a.othersExtended };
  }
  const fistNoHeart = cls.fist.gesture === 'fist' && cls.fist.pinchDist < GESTURE.pinchDist;
  const vNotOpen = cls.v.gesture === 'v' && cls.v.extended === 2 && cls.v.avgTip < GESTURE.extendTip * 2;
  // 交错判据不能抢走另外三形态：只有「拇食指交叉成 X」那一种命中 crossOK
  const crossOnlyHeart = ['open', 'fist', 'v', 'heart', 'heart-loose']
    .every((k) => cls[k].crossOK === false) && cls['heart-cross'].crossOK === true;

  // 四手势 → 四形态一一映射
  const mapping = {};
  for (const g of ['fist', 'open', 'v', 'heart']) {
    const fired = [];
    const sm = new GestureStateMachine((s) => fired.push(s));
    for (let i = 0; i < 6; i++) sm.push(g, 10000 + i * 40);
    mapping[g] = fired[0] || null;
  }

  // 连续帧确认（帧数取 config，不写死）
  const fired = [];
  const sm = new GestureStateMachine((s) => fired.push(s));
  let t = 10000;
  for (let i = 0; i < GESTURE.confirmFrames - 1; i++) sm.push('open', t += 40);
  const beforeConfirm = fired.length;
  sm.push('open', t += 40);
  const afterConfirm = fired.length;

  // 冷却窗口内不重复触发，过了 cooldownMs 再触发
  sm.push('fist', t += 40);
  for (let i = 0; i < 6; i++) sm.push('fist', t += 40);
  const inCooldown = fired.length;
  t += GESTURE.cooldownMs + 10;
  for (let i = 0; i < 6; i++) sm.push('fist', t += 40);
  const afterCooldown = fired.length;

  // One Euro + 死区：0.5 附近的小抖动应被吃掉，明显左移应能通过
  const f = new OneEuro();
  let quiet = true;
  for (let i = 0; i < 40; i++) {
    const v = deadZone(f.filter(Math.sin(i * 2.7) * 0.012, 1 / 30) * 2.0, GESTURE.deadZone);
    if (Math.abs(v) > 0.02) quiet = false;
  }
  const f2 = new OneEuro();
  let moved = 0;
  for (let i = 0; i < 40; i++) moved = deadZone(f2.filter(-0.30, 1 / 30) * 2.0, GESTURE.deadZone);

  // 手离开后缩放恢复默认、旋转归零
  let zoom = 1, rot = 0;
  const mockScene = { setRotationInput: (v) => { rot = v; }, setZoom: (v) => { zoom = v; }, resetZoom: () => { zoom = 1; } };
  const gc = new GestureController({ scene: mockScene, onShape: () => {}, onStatus: () => {}, dom: { video: {}, preview: {}, overlay: null } });
  mockScene.setZoom(1.35); mockScene.setRotationInput(0.6);
  gc.lastHandAt = 0;
  gc._lost();
  gc.dispose();
  const handLost = { zoom, rot, ok: zoom === 1 && rot === 0 };

  const pass = cls.open.gesture === 'open' && cls.fist.gesture === 'fist'
    && cls.v.gesture === 'v' && cls.heart.gesture === 'heart'
    && cls['heart-loose'].gesture === 'heart' && cls['heart-loose'].indexLead === false
    && cls['heart-cross'].gesture === 'heart' && cls['heart-cross'].pinchDist > GESTURE.crossTipGap
    && crossOnlyHeart && fistNoHeart && vNotOpen
    && mapping.fist === 'tree' && mapping.open === 'burst' && mapping.v === 'nebula' && mapping.heart === 'heart'
    && beforeConfirm === 0 && afterConfirm === 1 && inCooldown === 1 && afterCooldown === 2
    && quiet && moved < -0.4 && handLost.ok;

  return JSON.stringify({ cls, fistNoHeart, vNotOpen, crossOnlyHeart, mapping,
    confirm: { beforeConfirm, afterConfirm, frames: GESTURE.confirmFrames }, cooldown: { inCooldown, afterCooldown, ms: GESTURE.cooldownMs },
    filter: { quiet, moved: +moved.toFixed(3) }, handLost, pass });
}
