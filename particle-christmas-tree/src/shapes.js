// 四形态目标坐标预计算：全部在启动时一次性算好，运行时只做弹簧积分，不逐帧重算形状。
// 返回 { tree, burst, nebula, heart } 四组 Float32Array(N*3)，以及静态 attribute。
import { COUNT, TREE, NEBULA, FIREWORK, FIREWORK_START } from './config.js';
import * as THREE from 'three';

export function makeRng(seed) {
  let v = seed >>> 0;
  return () => { v = (v * 1664525 + 1013904223) >>> 0; return v / 4294967296; };
}
const gauss = (rng) => Math.sqrt(-2 * Math.log(Math.max(1e-6, rng()))) * Math.cos(2 * Math.PI * rng());
const TAU = Math.PI * 2;

// 角色分段：只影响颜色/尺寸/亮度，坐标由形态函数决定
const SEG = Object.freeze({
  foliage: 0.58,   // 枝叶主体
  garland: 0.70,   // 螺旋灯带
  bauble:  0.80,   // 红蓝白装饰球
  star:    0.835,  // 顶星 + 星芒
  dust:    0.94,   // 细星尘 / 闪点
  firework: 1.00,  // 树尖烟花专用（其余形态隐藏）
});
export const KIND = Object.freeze({ FOLIAGE: 0, GARLAND: 1, BAUBLE: 2, STAR: 3, DUST: 4, FIREWORK: 5 });

function roleOf(i) {
  const f = i / COUNT;
  if (f < SEG.foliage) return KIND.FOLIAGE;
  if (f < SEG.garland) return KIND.GARLAND;
  if (f < SEG.bauble) return KIND.BAUBLE;
  if (f < SEG.star) return KIND.STAR;
  if (f < SEG.dust) return KIND.DUST;
  return KIND.FIREWORK;
}

// ---- 颜色：暖金橙金为主，红蓝白装饰球穿插；亮度场烘焙成「成片高亮」而非逐点噪点 ----
const C = {
  deep:   new THREE.Color('#c96a18'),
  amber:  new THREE.Color('#ff9d3c'),
  gold:   new THREE.Color('#ffc45c'),
  bright: new THREE.Color('#ffe0a0'),
  star:   new THREE.Color('#ffd45e'),
  red:    new THREE.Color('#ff4f52'),
  blue:   new THREE.Color('#5b9dff'),
  white:  new THREE.Color('#fff2dc'),
  dust:   new THREE.Color('#ffe6b8'),
};
const _c = new THREE.Color();

function buildAttributes() {
  const rng = makeRng(20261222);
  const aColor = new Float32Array(COUNT * 3);
  const baseColor = new Float32Array(COUNT * 3);
  const aSize = new Float32Array(COUNT);
  const aSeed = new Float32Array(COUNT);
  const aKind = new Float32Array(COUNT);
  const aGlow = new Float32Array(COUNT);
  // 18 个装饰球球心：锥面上按黄金角 + 分层分布
  const baubleCenters = [];
  for (let k = 0; k < 18; k++) {
    const v = 0.10 + (k / 18) * 0.80;
    const a = k * 2.39996323 + rng() * 0.4;
    const r = TREE.R * Math.pow(1 - v, 0.92) * 1.03;
    baubleCenters.push([Math.cos(a) * r, v * TREE.H, Math.sin(a) * r, 0.30 + rng() * 0.20]);
  }

  for (let i = 0; i < COUNT; i++) {
    const role = roleOf(i);
    aKind[i] = role;
    const seed = rng();
    aSeed[i] = seed;
    // 基础色先不含亮度场；空间亮度在 bakeGlow() 里按树形态坐标统一烘焙
    if (role === KIND.FOLIAGE) {
      const t = seed;
      _c.copy(C.deep).lerp(C.amber, Math.min(1, t * 1.3)).lerp(C.gold, Math.max(0, t - 0.7) * 1.6);
      aSize[i] = 0.075 + Math.pow(rng(), 1.7) * 0.085;
    } else if (role === KIND.GARLAND) {
      _c.copy(C.gold).lerp(C.bright, rng() * 0.85);
      aSize[i] = 0.10 + rng() * 0.075;
    } else if (role === KIND.BAUBLE) {
      const q = rng();
      _c.copy(q < 0.42 ? C.red : q < 0.78 ? C.blue : C.white);
      aSize[i] = 0.065 + rng() * 0.060;
    } else if (role === KIND.STAR) {
      _c.copy(C.star).lerp(C.bright, rng() * 0.6);
      aSize[i] = 0.17 + rng() * 0.13;
    } else {
      _c.copy(C.dust);
      aSize[i] = 0.045 + Math.pow(rng(), 2.0) * 0.075;
    }
    baseColor.set([_c.r, _c.g, _c.b], i * 3);
    aColor.set([_c.r, _c.g, _c.b], i * 3);
    aGlow[i] = 0.5;
  }
  return { aColor, baseColor, aSize, aSeed, aKind, aGlow, baubleCenters, roleOf };
}

/** 成片高亮：亮度必须和「空间位置」相关，按索引算只会得到随机散点。
 *  用与灯带同向的螺旋带 + 低频斑块，让相邻粒子亮度接近，形成一大片一大片的明暗层次。 */
function bakeGlow(meta, tree) {
  const { aGlow, aColor, baseColor, aKind } = meta;
  for (let i = 0; i < COUNT; i++) {
    const x = tree[i * 3], y = tree[i * 3 + 1], z = tree[i * 3 + 2];
    const ang = Math.atan2(z, x);
    const h = Math.max(0, Math.min(1, y / TREE.H));
    const r = Math.hypot(x, z);
    const band = 0.5 + 0.5 * Math.sin(ang * 3.0 + h * 17.0 - r * 0.4);
    const patch = 0.5 + 0.5 * Math.sin(ang * 6.0 - h * 9.0 + 1.2);
    const g = 0.26 + 1.42 * Math.pow(0.68 * band + 0.32 * patch, 1.65);
    aGlow[i] = g;
    const kind = aKind[i];
    const boost = kind === KIND.STAR ? 1.20 + g * 0.34
      : kind === KIND.GARLAND ? 0.72 + g * 0.52
      : 0.54 + g * 0.95;
    aColor[i * 3] = Math.min(2.20, baseColor[i * 3] * boost);
    aColor[i * 3 + 1] = Math.min(2.20, baseColor[i * 3 + 1] * boost);
    aColor[i * 3 + 2] = Math.min(2.20, baseColor[i * 3 + 2] * boost);
  }
}

/** 烟花段的静态 attribute：红黄蓝绿紫逐粒子随机 + 不同点大小。
 *  必须在 bakeGlow() 之后调用 —— 亮度场按树空间坐标烘焙，会把彩色乘出偏色。 */
function bakeFirework(meta) {
  const rng = makeRng(505);
  const palette = FIREWORK.colors.map((hex) => new THREE.Color(hex));
  const N = COUNT - FIREWORK_START, G = FIREWORK.groups;
  for (let i = FIREWORK_START; i < COUNT; i++) {
    // 每组一个主色（占 72%），其余混入其它四色 → 每次爆炸的主色不同，
    // 红黄蓝绿紫轮换，比"每组都是均匀混色"更像真烟花
    const g = Math.min(G - 1, Math.floor((i - FIREWORK_START) / (N / G)));
    const k = (g + (rng() < 0.28 ? 1 + Math.floor(rng() * 4) : 0)) % palette.length;
    const c = palette[k];
    meta.aColor[i * 3] = c.r * 1.70;
    meta.aColor[i * 3 + 1] = c.g * 1.70;
    meta.aColor[i * 3 + 2] = c.b * 1.70;
    meta.aKind[i] = KIND.FIREWORK;
    // 点精灵尺寸（≈火花点直径），023 与爆开半径同步 ×1.5，团放大后密度不塌
    meta.aSize[i] = 0.0825 + Math.pow(rng(), 1.35) * 0.3225;
    meta.aGlow[i] = 1.10;
    meta.aSeed[i] = rng();
  }
}

/** 左右水平星芒必须"一样"：坐标轮转只能保证粒子数相同，静态 attribute（aSize / 空间亮度场
 *  aGlow+aColor / 闪烁相位 aSeed）仍是各自随机的，实测左比右稳定亮约 3 倍。
 *  这里把左右水平星芒按生成顺序一一配对，复制右侧属性到左侧 → 亮度、尺寸、闪烁完全镜像。
 *  必须在 bakeGlow() 之后调用（空间亮度场本身也带左右不对称）。 */
function symmetrizeStarSparks(meta, mask) {
  const L = [], R = [];
  for (let i = 0; i < COUNT; i++) {
    if (mask[i] === 1) L.push(i);
    else if (mask[i] === 2) R.push(i);
  }
  const { aColor, aSize, aSeed, aGlow } = meta;
  const n = Math.min(L.length, R.length);
  for (let k = 0; k < n; k++) {
    const a = L[k], b = R[k];
    aColor[a * 3] = aColor[b * 3];
    aColor[a * 3 + 1] = aColor[b * 3 + 1];
    aColor[a * 3 + 2] = aColor[b * 3 + 2];
    aSize[a] = aSize[b]; aGlow[a] = aGlow[b]; aSeed[a] = aSeed[b];
  }
}

// ---------- ① 树：圆锥螺旋枝叶 + 灯带 + 装饰球 + 顶星 ----------
function buildTree(meta) {
  const rng = makeRng(101);
  const out = new Float32Array(COUNT * 3);
  // 左右对称的 5 条星芒方向；按命中顺序确定性轮转，避免随机分配让某一条偏亮/偏稀
  const SPARK_DIRS = [Math.PI, 3 * Math.PI / 4, Math.PI / 2, Math.PI / 4, 0];
  // 1 = 左水平星芒 / 2 = 右水平星芒，供 symmetrizeStarSparks() 做属性镜像配对
  const sparkMask = new Uint8Array(COUNT);
  let spark = 0;
  const { baubleCenters } = meta;
  for (let i = 0; i < COUNT; i++) {
    const role = meta.roleOf(i);
    let x, y, z;
    if (role === KIND.GARLAND) {
      // 主螺旋灯带：贴着锥面走，转角连续，读起来是一条缠绕的灯串
      const v = 1 - Math.sqrt(1 - rng());   // 与枝叶同口径的侧面积均匀，避免上半部灯带密度反超树体
      const a = v * TREE.turns * TAU + (rng() - 0.5) * 0.16;
      const r = TREE.R * Math.pow(1 - v, 0.92) * (1.02 + (rng() - 0.5) * 0.05);
      x = Math.cos(a) * r; y = v * TREE.H; z = Math.sin(a) * r;
    } else if (role === KIND.BAUBLE) {
      const c = baubleCenters[Math.floor(rng() * baubleCenters.length)];
      const u = rng() * 2 - 1, p = rng() * TAU, s = Math.sqrt(1 - u * u);
      const rr = c[3] * (0.72 + rng() * 0.34);
      x = c[0] + s * Math.cos(p) * rr;
      y = c[1] + u * rr;
      z = c[2] + s * Math.sin(p) * rr;
    } else if (role === KIND.STAR) {
      const q = rng();
      const R = TREE.starR, Ri = R * TREE.starInner;
      let sx, sy;
      if (q < 0.88) {
        // 正五角星、尖朝上：外顶点 k=0,2,4,6,8 位于 π/2 + k·π/5（间隔 72°），
        // 内外半径比 1/φ² = 0.382。60% 贴边让轮廓锐利，其余向中心填充金粉。
        const k = Math.floor(rng() * 10), f = rng();
        const v0 = Math.PI / 2 + k * Math.PI / 5, v1 = Math.PI / 2 + (k + 1) * Math.PI / 5;
        const r0 = k % 2 === 0 ? R : Ri, r1 = k % 2 === 0 ? Ri : R;
        const inner = rng() < 0.60 ? 0.90 + rng() * 0.10 : Math.sqrt(rng()) * 0.90;
        sx = (Math.cos(v0) * r0 * (1 - f) + Math.cos(v1) * r1 * f) * inner;
        sy = (Math.sin(v0) * r0 * (1 - f) + Math.sin(v1) * r1 * f) * inner;
      } else {
        // 左右对称的 5 条星芒：左水平 / 左上 / 正上 / 右上 / 右水平。
        // 旧版只有 0/45/90/135° 四个方向，右侧水平有光线、左侧水平缺一条（用户截图指出）。
        // 向下不设，树尖本身会挡住；5 个方向按命中顺序轮转，左右两侧粒子数严格一致。
        const dir = SPARK_DIRS[spark++ % SPARK_DIRS.length];
        if (dir === Math.PI) sparkMask[i] = 1;
        else if (dir === 0) sparkMask[i] = 2;
        const len = R * (1.10 + rng() * 0.85);
        sx = Math.cos(dir) * len; sy = Math.sin(dir) * len;
      }
      // 只在 XY 平面朝屏幕（法线 +Z）。树自转在 CPU 侧只旋转「非顶星」的目标坐标，
      // 顶星段跳过，所以自转/手势旋转时始终是「尖朝上的正五角星」，不会被压成一条线。
      x = sx; z = (rng() - 0.5) * 0.10; y = TREE.starY + sy;
    } else if (role === KIND.FIREWORK) {
      // 运行时由 ParticleSystem._updateFireworks() 每帧覆写，这里只给待命点（顶尖）
      x = 0; y = TREE.starY + TREE.starR; z = 0;
    } else {
      // 圆锥枝叶：侧面积均匀采样（密度 ∝ r(y)）+ 角度均匀 + 体积填充 → 密实锥体，
      // 螺旋感交给灯带和高亮亮度场，避免枝叶挤成几条细线
      const v = 1 - Math.sqrt(1 - rng());
      y = v * TREE.H;
      const a = rng() * TAU + v * TREE.turns * TAU * 0.14;
      const f = 0.28 + 0.80 * Math.pow(rng(), 0.72);
      const r = TREE.R * Math.pow(1 - v, 0.92) * f;
      x = Math.cos(a) * r; z = Math.sin(a) * r;
      if (role === KIND.DUST) {
        // 细星尘铺一层更宽的内外体积与地面附近漂浮
        x *= 0.72 + rng() * 0.75; z *= 0.72 + rng() * 0.75;
        y += gauss(rng) * 0.55 - 0.4;
      }
    }
    out.set([x, y, z], i * 3);
  }
  return { coords: out, sparkMask };
}

// ---------- ② 爆炸：球面均匀方向 + 三层半径 + 漂浮 ----------
function buildBurst() {
  const rng = makeRng(202);
  const out = new Float32Array(COUNT * 3);
  const layers = [9.6, 14.4, 20.2];
  for (let i = 0; i < COUNT; i++) {
    const u = rng() * 2 - 1, p = rng() * TAU, s = Math.sqrt(1 - u * u);
    const R = layers[i % 3] + gauss(rng) * 1.15;
    out.set([s * Math.cos(p) * R, 7.0 + u * R * 0.82, s * Math.sin(p) * R], i * 3);
  }
  return out;
}

// ---------- ③ 星云：倾斜椭圆星系盘 ----------
// 参考图结构：暖白亮核 → 暖橙过渡 → 蓝色盘/两条旋臂 → 旋臂内侧暗尘埃带 → 背景白星点，
// 外加右下角一个小的伴星系亮团；配色由 particles.js 的 nebCol 控制（已回退到蓝色仙女座版）。
// 全部在「圆盘本地坐标 (dx,dy)」生成，再按 R(tilt)·(dx, flatten*dy) 投影成倾斜椭圆，
// 启动时一次性算完，运行时不旋转 —— 从树/爆炸/爱心切过来就是弹簧直接聚集成盘。
// 背景星点改为按屏幕世界坐标做矩形均匀分布，「铺满整个屏幕」而不是挤在半径 20 的椭圆里；
// spanX/spanY 留了余量，zoom 0.72~1.45 与常见宽高比下四角都有星点。
// 032：盘不再在固定半径硬截断成清晰椭圆 —— 主体盘 + 26% 指数长尾外晕（rr 到约 22）、
// 多频角度起伏、径向 tone 淡出，外缘逐渐消散；背景可见星点从 1440 增到约 4800。
// role: 0 核球 / 1 蓝盘旋臂（含外晕）/ 2 暗尘埃 / 3 背景星点（含伴星系）
// tone: 0 暗尘 → 0.3~0.6 蓝盘 → 0.8~1.0 暖白核 / 白星，同时驱动色阶与亮度
// edge: 1 表示长尾外晕，只用于从 computeBounds 中排除（不上传 shader）
function buildNebula() {
  const rng = makeRng(303);
  const out = new Float32Array(COUNT * 3);
  const role = new Float32Array(COUNT);
  const tone = new Float32Array(COUNT);
  const edge = new Uint8Array(COUNT);   // 032：长尾外晕不参与缩放包围盒，否则主体会被外缘拉小
  const CT = Math.cos(NEBULA.tilt), ST = Math.sin(NEBULA.tilt);
  const F = NEBULA.flatten;
  const CY = 7.0;

  for (let i = 0; i < COUNT; i++) {
    const q = i / COUNT;
    // 032：背景星点扩到 q>=0.74。末 6% 是烟花段（星云下 vis=0），
    // 所以真正可见的是 0.74~0.94 这 20% ≈ 4800 颗，原来只有 0.88~0.94 ≈ 1440 颗。
    const r = q < 0.13 ? 0 : q < 0.68 ? 1 : q < 0.74 ? 2 : 3;
    role[i] = r;
    let px, py, pz = 0, t;

    if (r === 0) {
      // 核球：小而极密的暖白亮核，向外过渡成暖橙
      const rr = Math.pow(rng(), 1.70) * 4.20;
      const a = rng() * TAU;
      const dx = Math.cos(a) * rr, dy = Math.sin(a) * rr;
      px = dx * CT - dy * F * ST;
      py = CY + dx * ST + dy * F * CT;
      pz = gauss(rng) * 0.55;
      t = 0.60 + 0.30 * (1 - Math.pow(rr / 4.20, 0.70)) + 0.04 * rng();
    } else if (r === 1 || r === 2) {
      // 032 边缘柔化：原来 rr = 2.2 + pow(rng,0.9)*12.5 在 14.7 处硬截断，
      // 投影后就是一圈边界清晰的椭圆。改成「主体盘 + 长尾外晕 + 角度起伏 + 亮度淡出」：
      const dust = r === 2;
      const halo = !dust && rng() < 0.20;   // 约 1/5 盘粒子做指数长尾外晕
      edge[i] = halo ? 1 : 0;
      const rr = halo
        ? 9.0 + 3.5 * (-Math.log(Math.max(1e-5, 1 - rng() * 0.955)))  // 9 → 约 20，密度连续衰减无截断
        : (dust ? 3.0 : 2.2) + Math.pow(rng(), dust ? 0.75 : 0.90) * (dust ? 10.0 : 11.8);
      const arm = i % 2;
      const spiral = arm * Math.PI + Math.log(rr) * 1.65 + (dust ? 0.22 : 0)
                   + gauss(rng) * (dust ? 0.12 : halo ? 0.55 : 0.26);
      // 外晕大多不贴旋臂，散成雾状碎团，避免最外圈勾出两条清晰螺旋线
      const a = (!dust && rng() < (halo ? 0.78 : 0.30)) ? rng() * TAU : spiral;
      // 角度相关的短轴伸缩（多频叠加），把完美椭圆轮廓打散成不规则起伏
      const wobble = 1 + 0.13 * Math.sin(3 * a + 0.7) + 0.08 * Math.sin(7 * a + 2.3)
                       + 0.04 * Math.sin(13 * a + 1.1);
      const dx = Math.cos(a) * rr, dy = Math.sin(a) * rr * wobble;
      px = dx * CT - dy * F * ST;
      py = CY + dx * ST + dy * F * CT;
      pz = gauss(rng) * (halo ? 0.85 : 0.35) * (1 - Math.min(rr, 16) / 18);
      // 内侧约一半的盘粒子走暖橙/粉褐核晕，形成参考图「白核 → 暖橙 → 蓝盘」的过渡；
      // 外盘 tone 压在蓝段，不渗暖色，否则蓝色旋臂会被洗灰
      let base;
      if (!dust && rr < 6.8 && rng() < 0.58) {
        base = 0.62 + 0.16 * (1 - rr / 6.8) + 0.05 * rng();
      } else {
        base = dust ? 0.05 + 0.12 * rng()
                    : 0.26 + 0.24 * (1 - Math.min(rr, 14.7) / 14.7) + 0.08 * rng();
      }
      // 径向连续淡出：外缘变暗、变小、偏暗灰蓝，自然融进背景星场而不是被一圈亮点封边
      const fade = Math.exp(-Math.pow(Math.max(0, rr - 7.0) / 7.5, 1.7));
      t = base * (0.22 + 0.78 * fade);
    } else {
      // 背景星点：静止的深空星场，矩形均匀铺满可见屏幕（不再挤在星系周围的椭圆里）。
      // 其中一小撮聚成右下角的伴星系小椭圆，保留原构图的一点层次。
      if (rng() < 0.10) {
        const a = rng() * TAU, rr = Math.sqrt(rng());
        px = 7.6 + Math.cos(a) * rr * 1.40;
        py = 1.4 + Math.sin(a) * rr * 0.52;
        t = 0.52 + 0.30 * rng();
      } else {
        px = (rng() * 2 - 1) * NEBULA.spanX;
        py = CY + 1.2 + (rng() * 2 - 1) * NEBULA.spanY;
        // 大多数是暗细星，少量蓝白亮星；避免星场糊成一片均匀亮点
        t = 0.38 + 0.60 * Math.pow(rng(), 1.55);
      }
      pz = gauss(rng) * 0.9;
    }
    out.set([px, py, pz], i * 3);
    tone[i] = Math.min(1, t);
  }
  return { coords: out, role, tone, edge };
}

// ---------- ④ 爱心：饱满外形 + 全域均匀填充 ----------
// 外形用隐函数 (x²+y²-1)³ - x²y³ ≤ 0 拒绝采样：F=0 是轮廓、F 越负越靠内。
// 不能用「参数方程轮廓 × u 径向内缩」（凹口内缩射线会折叠成 V 形焦散亮弧），
// 也不能按 t 均匀采样（hx=16sin³t 在 t≈0/π 导数趋零会堆出中缝）。
// 每个 XY 点只取一个 z（厚度随 bulge 变）→ 投影密度处处均匀，无中心暗洞、无厚度等值线，
// 体积感来自前后厚度而非粒子数 —— 这是已认可的「饱满 + 均匀」构建形式，本轮不动。
// 视觉配平也彻底交回公共链路：不再有 aHeartGrain 颗粒分级、aHeartShade 专属亮度场，
// 爱心与树/爆炸/星云共用 aColor / aSize / aGlow / FRAG 圆点，清晰度自然一致。
// 本轮只改宽高比：左右更宽、上下更短（宽/高 0.88 → 1.20），饱满度与颜色不变。
function buildHeart() {
  const rng = makeRng(404);
  const out = new Float32Array(COUNT * 3);
  const CY = 6.20;                         // 视觉重心，与 MOTION.heartCenter 对齐
  // 左右更宽、上下更短：宽/高 ≈ 1.20（原 0.88），双耳更开、下尖收短，形状更饱满
  const SX = 20.2 / 2.278;                // 隐函数 x∈[-1.139, 1.139] → 宽 20.2
  const SY = 16.8 / 2.228;                // 隐函数 y∈[-0.992, 1.236] → 高 16.8
  const YMID = 0.122;
  const DEPTH = 3.20;                      // 颗粒壳的前后厚度

  /** 在包围盒内拒绝采样。body 全域均匀 / edge 紧贴轮廓取点供毛边外抛 */
  const sample = (band) => {
    for (;;) {
      const X = (rng() * 2 - 1) * 1.16;
      const Y = (rng() * 2 - 1) * 1.30;
      const sp = X * X + Y * Y - 1;
      const F = sp * sp * sp - X * X * Y * Y * Y;
      if (F > 0) continue;
      if (band === 'edge' && F < -0.12) continue;   // 毛边从紧贴轮廓的点向外抛
      const u = Math.pow(Math.min(1, Math.max(0, 1 + F)), 1.25);
      const bulge = Math.sqrt(Math.max(0, 1 - u * u));
      return { X, Y, u, bulge };
    }
  };

  for (let i = 0; i < COUNT; i++) {
    const q = rng();
    // 97.5% 全域均匀填充 / 2.5% 外缘飞散毛边（毛边收干净，轮廓才利落）
    const band = q < 0.975 ? 'body' : 'edge';
    const { X, Y, bulge } = sample(band);
    let px = X, py = Y, j;
    if (band === 'edge') {
      // 沿随机方向小幅外抛，偏移随幂律衰减
      const a = rng() * TAU;
      const d = 0.010 + 0.10 * Math.pow(rng(), 2.2);
      px += Math.cos(a) * d; py += Math.sin(a) * d;
      j = 0.045;
    } else {
      j = 0.020;                              // 抖动收小，轮廓不被颗粒糊掉
    }
    px = px * SX + gauss(rng) * j * SX;
    // 靠近中轴的上半部做平滑下压，加深 V 凹口（0.10→0.16），心形读得更明确；
    // 平滑变换不会产生折叠焦散或相干亮弧，下尖保持自然收尖。
    const notch = 0.16 * Math.exp(-((X / 0.34) ** 2)) * Math.max(0, (Y - 0.55) / 0.70);
    const pyW = CY + (py - notch - YMID) * SY + gauss(rng) * j * SY;
    let pz;
    if (band === 'edge') pz = gauss(rng) * 0.18;
    // 全域每个 XY 点只取一个 z，前后严格对称；中心 bulge 大 → 前后更厚，
    // 但粒子数不随 bulge 变，所以投影密度处处均匀、不会画出中心暗洞或厚度等值线
    else pz = (rng() * 2 - 1) * DEPTH * (0.35 + 0.65 * bulge);
    out.set([px, pyW, pz], i * 3);
  }
  return { coords: out };
}

/** 各形态「主体」包围盒：0.5%~99.5% 分位（几乎纳入全部粒子，只砍掉极少数飞散离群点）；
 *  星云排除全屏背景星点。供 scene.js 把手势缩放上限约束到「主体长宽 ≤ 对应屏幕维度的 80%」。 */
function computeBounds(targets, nebulaRole, nebulaEdge) {
  const out = {};
  for (const key of Object.keys(targets)) {
    const a = targets[key];
    const xs = [], ys = [], az = [];
    for (let i = 0; i < FIREWORK_START; i++) {                   // 烟花段不算主体
      // 背景星点不算主体；032 的长尾外晕也不算，否则缩放下限被外缘拉小、主体变小
      if (key === 'nebula' && (nebulaRole[i] >= 2.5 || nebulaEdge[i])) continue;
      xs.push(a[i * 3]); ys.push(a[i * 3 + 1]); az.push(Math.abs(a[i * 3 + 2]));
    }
    xs.sort((u, v) => u - v); ys.sort((u, v) => u - v); az.sort((u, v) => u - v);
    const lo = Math.floor(xs.length * 0.005);
    const hi = Math.min(xs.length - 1, Math.ceil(xs.length * 0.995) - 1);
    // maxAbsZ 供 scene.js 算透视放大：靠近相机的粒子投影更大，只看世界坐标会低估屏幕占比
    out[key] = Object.freeze({ minX: xs[lo], maxX: xs[hi], minY: ys[lo], maxY: ys[hi], maxAbsZ: az[hi] });
  }
  return Object.freeze(out);
}

/** 一次性构建四组目标坐标 + 静态 attribute */
export function buildShapes() {
  const meta = buildAttributes();
  const t = buildTree(meta);
  const tree = t.coords;
  bakeGlow(meta, tree);
  symmetrizeStarSparks(meta, t.sparkMask);
  bakeFirework(meta);
  const heart = buildHeart();
  const nebula = buildNebula();
  const targets = { tree, burst: buildBurst(), nebula: nebula.coords, heart: heart.coords };
  return {
    ...meta,
    aNebulaRole: nebula.role,
    aNebulaTone: nebula.tone,
    bounds: computeBounds(targets, nebula.role, nebula.edge),
    targets,
  };
}
