// 手势 → 形态：四个独立手势一一对应四形态，3 帧确认 + 450ms 冷却（见 config.GESTURE）。
// 握拳 → 树 / 露掌心 → 爆炸 / V 字 → 星云 / 比心 → 爱心
import { GESTURE } from './config.js';

export const GESTURE_LABEL = Object.freeze({
  fist: '握拳', open: '露掌心', v: 'V 字', heart: '比心', none: '—',
});

/** 把 21 个 landmarks 归成 4 类手势 + none，并给出旋转/缩放所需的连续量。
 *
 *  尺度处理（真机适配关键）：MediaPipe 的 x 归一化到图像宽、y 归一化到图像高，
 *  两者尺度不同，直接 hypot 混合会把所有距离算歪。先把 x 乘 aspect 统一到同一尺度，
 *  之后所有判据都用「/ 掌宽」的无量纲比值，手离镜头远近不影响分类。
 *
 *  伸指判据用「指尖到掌心距离 / 掌宽」：真实 landmarks 上伸展约 1.3~1.6、
 *  收拢约 0.45~0.65，与阈值有充足余量，手离镜头远近不影响分类。
 *
 *  防误判：🫰 的重点是「大拇指与食指交错」—— 上方两根交叉成 X，指尖是分开的，
 *  因此主判据是「拇指指节线段与食指指节线段在投影上相交 + 交点在掌心前方 + 两指尖分开」；
 *  两指紧贴看不出交叉的姿态由 pinchOK 兜住；食指与中指交错只作诊断，
 *  不参与判定（那正是 V 字的几何形状，抢过来会让星云手势失效）。
 *  V 字必须要求无名/小指收拢且食中指确实张开，且优先级低于比心但不与交错混淆。 */

/** 两线段严格内部相交则返回交点，端点搭接/共线不算交错 */
function segIntersect(a, b, c, d) {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const qp = { x: c.x - a.x, y: c.y - a.y };
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) return null;
  return { x: a.x + t * r.x, y: a.y + t * r.y };
}

/** 两组指节线段任一对相交，就返回第一次的交点（对骨架估读偏差更鲁棒） */
function fingersCross(P, segsA, segsB) {
  let count = 0, point = null;
  for (const [a, b] of segsA) {
    for (const [c, d] of segsB) {
      const hit = segIntersect(P(a), P(b), P(c), P(d));
      if (hit) { count++; if (!point) point = hit; }
    }
  }
  return { count, point };
}

// 指尖 → MCP / 指节的分段；MediaPipe 21 点骨架：拇指 1~4、食指 5~8、中指 9~12
const THUMB_SEGS = [[4, 3], [4, 2], [3, 2]];
const INDEX_SEGS = [[8, 7], [8, 6], [8, 5], [7, 5]];
const MIDDLE_SEGS = [[12, 11], [12, 10], [12, 9], [11, 9]];

export function analyze(lms, aspect = 1) {
  if (!Array.isArray(lms) || lms.length < 21 || !lms[0] || !Number.isFinite(lms[0].x)) return null;
  const pts = lms.map((p) => ({ x: p.x * aspect, y: p.y }));
  const P = (i) => pts[i];
  const dist = (a, b) => Math.hypot(P(a).x - P(b).x, P(a).y - P(b).y);
  const palm = {
    x: (P(0).x + P(5).x + P(9).x + P(13).x + P(17).x) / 5,
    y: (P(0).y + P(5).y + P(9).y + P(13).y + P(17).y) / 5,
  };
  const toPalm = (i) => Math.hypot(P(i).x - palm.x, P(i).y - palm.y);
  const palmWidth = Math.max(0.045, dist(5, 17));
  const fw = { x: P(9).x - P(0).x, y: P(9).y - P(0).y };
  const fl = Math.hypot(fw.x, fw.y) || 1;
  fw.x /= fl; fw.y /= fl;

  // 每指：伸展 = 指尖离掌心够远且明显远于该指 PIP；收拢 = 指尖贴掌心
  const FINGERS = [[8, 6], [12, 10], [16, 14], [20, 18]];
  const tipPalm = FINGERS.map(([tip, pip]) => ({
    tip: toPalm(tip) / palmWidth, pip: toPalm(pip) / palmWidth,
  }));
  const extendedMask = tipPalm.map((d) => d.tip > GESTURE.extendTip && d.tip > d.pip * GESTURE.extendGain);
  const foldedMask = tipPalm.map((d) => d.tip < GESTURE.foldTip);
  const extended = extendedMask.filter(Boolean).length;
  const avgTip = tipPalm.reduce((a, d) => a + d.tip, 0) / tipPalm.length;

  // V 字：食指 + 中指伸展并张开，无名指 + 小指收拢，且拇指没有去碰食指
  const pinchDist = dist(4, 8) / palmWidth;
  const vSpread = dist(8, 12) / palmWidth;
  const vSign = extendedMask[0] && extendedMask[1]
    && foldedMask[2] && foldedMask[3]
    && vSpread > GESTURE.vSpread
    && pinchDist > 0.40;

  // 🫰 主判据：拇指与食指的指节线段交错（上方两根交叉成 X）
  const ti = fingersCross(P, THUMB_SEGS, INDEX_SEGS);
  // 常见变体：食指与中指交错、拇指在下方压住其余手指，也算爱心
  const im = fingersCross(P, INDEX_SEGS, MIDDLE_SEGS);
  const thumbIndexCross = ti.count > 0;
  const crossAlt = im.count > 0;
  const crossPoint = ti.point;
  // 交点沿掌方向的前伸量 / 掌宽：手指伸出去才交得起来，握拳的叠压点贴在掌心
  const crossFront = crossPoint
    ? ((crossPoint.x - palm.x) * fw.x + (crossPoint.y - palm.y) * fw.y) / palmWidth
    : -Infinity;
  // 交错时两指尖必然分开；紧贴的 OK 圈 / 握拳搭指走下面的 pinch 旧路径
  const crossTipGap = pinchDist;
  const crossOK = thumbIndexCross
    && crossFront > GESTURE.crossFront
    && crossTipGap > GESTURE.crossTipGap;

  // 旧路径（替代理由）：两指紧贴、投影上看不出交叉，仍按「靠近 + 交点靠前」判定
  const mid = { x: (P(4).x + P(8).x) / 2, y: (P(4).y + P(8).y) / 2 };
  const front = (mid.x - palm.x) * fw.x + (mid.y - palm.y) * fw.y;
  const othersFolded = foldedMask.slice(1).filter(Boolean).length;
  const indexLead = tipPalm[0].tip > GESTURE.extendTip * GESTURE.heartIndexLead
    && tipPalm[0].tip > tipPalm[1].tip * GESTURE.heartIndexGain;
  const othersExtended = extended - (extendedMask[0] ? 1 : 0);
  const pinchClose = pinchDist < GESTURE.pinchDist;
  const frontMin = Math.max(GESTURE.pinchFront * (palmWidth / 0.16), GESTURE.pinchFrontFloor);
  const frontAhead = front > frontMin;
  const pinchOK = pinchClose && frontAhead
    && (indexLead || othersFolded >= 2 || front > 0.12);

  const heart = (crossOK || pinchOK) && !vSign;

  // 优先级：比心 > V 字 > 握拳 > 露掌心（四者几何互斥，优先级只用于兜底边界态）
  let gesture = 'none';
  if (heart) gesture = 'heart';
  else if (vSign) gesture = 'v';
  // 握拳 / 张掌按平均指尖距放宽，握拳另要求手腕在中指根下方（横搭的手不算）
  else if (extended === 0 && avgTip < GESTURE.fistTip
      && P(0).y - P(9).y > palmWidth * 0.5) gesture = 'fist';
  else if (extended >= 3 && avgTip > GESTURE.openTip) gesture = 'open';

  return {
    gesture,
    // 预览画面做了 CSS 镜像，landmarks 没有；同步镜像后左右移旋转方向才与视觉一致
    palmX: 1 - palm.x / aspect,
    palmWidth, front, pinchDist, vSpread, avgTip, extended, othersExtended,
    indexLead, othersFolded, pinchClose, frontAhead, frontMin,
    thumbIndexCross, crossAlt, crossCount: ti.count,
    crossFront: Number.isFinite(crossFront) ? +crossFront.toFixed(3) : null,
    crossTipGap: +crossTipGap.toFixed(3), crossOK, pinchOK,
    tipPalm: tipPalm.map((d) => +d.tip.toFixed(2)),   // 诊断用：四指指尖/掌宽
    // 掌宽 → 缩放：手靠近镜头掌宽变大 → 画面放大
    zoom: Math.max(0.72, Math.min(1.45, palmWidth / 0.16)),
  };
}

const SHAPE_OF = Object.freeze({ fist: 'tree', open: 'burst', v: 'nebula', heart: 'heart' });

export class GestureStateMachine {
  constructor(onShape) {
    this.onShape = onShape;
    this.candidate = 'none';
    this.frames = 0;
    this.lastTriggerAt = -Infinity;
    this.lastGesture = 'none';
  }

  /** 返回本次是否触发了形态切换 */
  push(gesture, now) {
    this.lastGesture = gesture;
    if (gesture === 'none') {
      // 确认途中夹一两帧「未识别」不清零，连续丢帧才放弃（真机单帧抖动很常见）
      this.misses = (this.misses || 0) + 1;
      if (this.misses > GESTURE.missTolerance) { this.candidate = 'none'; this.frames = 0; }
      return false;
    }
    this.misses = 0;
    if (gesture !== this.candidate) { this.candidate = gesture; this.frames = 0; }
    this.frames++;
    if (this.frames < GESTURE.confirmFrames) return false;
    if (now - this.lastTriggerAt < GESTURE.cooldownMs) return false;

    const shape = SHAPE_OF[gesture];
    if (!shape) return false;
    this.lastTriggerAt = now;
    this.frames = 0;
    this.onShape(shape, gesture);
    return true;
  }

  reset() { this.candidate = 'none'; this.frames = 0; this.misses = 0; }
}
