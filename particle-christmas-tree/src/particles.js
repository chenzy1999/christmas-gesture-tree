// 单个 BufferGeometry + 单个 Points + 单个 ShaderMaterial = 单次 draw call。
// 四形态目标坐标已预计算；这里只做 CPU 弹簧积分（含星云目标刚性旋转）与 shader 侧的漂浮/染色/闪烁/心跳。
import * as THREE from 'three';
import { COUNT, SPRING, ALPHA, MOTION, NEBULA, TREE, FIREWORK, FIREWORK_START } from './config.js';
import { buildShapes, makeRng, KIND } from './shapes.js';

const VERT = /* glsl */`
attribute vec3 aColor;
attribute float aSize;
attribute float aSeed;
attribute float aKind;
attribute float aGlow;
attribute float aNebulaRole;   // 0 核球 / 1 蓝盘旋臂 / 2 暗尘埃 / 3 背景星点
attribute float aNebulaTone;   // 0 暗尘 → 1 暖白核，驱动色阶与亮度
attribute float aFireworkFade; // 烟花逐帧淡出（动态 attribute，非烟花段恒为 1）
uniform float uTime, uPixelRatio, uZoom, uAlphaBase, uAlphaMax;
uniform float uBurst, uNebula, uHeart, uTree;
uniform float uHeartPhase, uHeartSqueeze, uHeartThrob, uHeartFlash;
uniform float uFocusDepth;
uniform vec2 uHeartCenter;
varying vec3 vColor;
varying float vAlpha, vKind, vSeed, vGlow;

// 036：段边界抖动由 (段号, aSeed) 哈希决定，逐星逐段不同且完全确定性（不需要逐帧上传状态）。
// jit ∈ [-0.125, 0.125]，边界 B(n) = n*1.25 + jit(n)，
// 故段长 B(n+1)-B(n) = 1.25 + jit(n+1)-jit(n) ∈ [1.0, 1.5] 秒。
float starHash(float n, float seed) { return fract(sin(n * 12.9898 + seed * 78.233) * 43758.5453); }
float starJit(float n, float seed) { return (starHash(n, seed) - 0.5) * 0.25; }

void main(){
  float ph = aSeed * 43.0;
  vec3 pos = position;

  // 树自转与星云自转都在 CPU 侧对「目标坐标」做（见 update），shader 不做任何位置旋转。
  // group.rotation.y 恒为 0：切形态时图层绝不整体转，只有弹簧把粒子逐个重组到新目标。

  // 爱心：lub-dub 双脉冲心跳（主「咚」+ 次「咚」），整体收缩回弹 + 径向震颤。
  // 相位由 CPU 按当前心跳频率累积（uHeartPhase），改频率不会让相位跳变；
  // hb 再乘形态权重，切进/切出爱心时振幅平滑淡入淡出。
  float phase = fract(uHeartPhase);
  float q1 = (phase - 0.10) / 0.052;
  float q2 = (phase - 0.31) / 0.070;
  float beat = exp(-q1 * q1) + 0.55 * exp(-q2 * q2);
  float hb = beat * uHeart;
  vec2 hrel = pos.xy - uHeartCenter;
  vec2 hdir = hrel / max(length(hrel), 0.001);
  float jitter = uHeartThrob * hb * (0.55 + 0.45 * sin(ph * 3.1 + uTime * 24.0));
  pos.xy = uHeartCenter + hrel * (1.0 - uHeartSqueeze * hb) + hdir * jitter;
  pos.z *= 1.0 + 0.12 * hb;   // 心跳时前后一起鼓起，像气球充气；hb 已乘 uHeart

  // 034 位置通道：背景恒星（role>=3）彻底不动 —— 不参与这里的 shader 漂浮，
  // 也不参与 update() 里「只对 role<2.5 的目标坐标做」的星云自转。
  // 星云盘保留极缓慢的气体漂浮；爆炸形态的球面漂移 uBurst*0.62 与本形态权重互斥，
  // 所以星云里只有气体在动、恒星原地不动，和爆炸形态整团漂浮明确区分。
  float starMask = step(2.5, aNebulaRole);
  float drift = uBurst * 0.62 + uNebula * 0.10 * (1.0 - starMask) + uHeart * 0.10;
  pos += vec3(sin(uTime * 0.42 + ph), cos(uTime * 0.35 + ph * 1.3), sin(uTime * 0.31 + ph * 0.7)) * drift;
  // 星云色阶（仙女座）：暗尘埃 → 蓝盘/旋臂 → 暖橙过渡 → 暖白亮核；
  // 背景星点另走白/蓝白，亮度由 aNebulaTone 一并驱动，不再用树形态的 aGlow 随机染色
  vec3 nebCol = mix(vec3(0.16, 0.20, 0.30), vec3(0.30, 0.58, 1.00), smoothstep(0.06, 0.34, aNebulaTone));
  nebCol = mix(nebCol, vec3(0.62, 0.80, 1.00), smoothstep(0.34, 0.62, aNebulaTone) * 0.55);
  nebCol = mix(nebCol, vec3(1.00, 0.66, 0.44), smoothstep(0.62, 0.80, aNebulaTone));
  nebCol = mix(nebCol, vec3(1.00, 0.95, 0.86), smoothstep(0.80, 1.00, aNebulaTone));
  vec3 starCol = mix(vec3(0.62, 0.76, 1.00), vec3(0.96, 0.98, 1.00), aNebulaTone);
  nebCol = mix(nebCol, starCol, starMask);
  vColor = mix(aColor, nebCol * (0.38 + 0.72 * aNebulaTone), uNebula);
  // 爱心沿用圣诞树的暖金橙金色阶（aColor），不做任何形态专属染色：
  // 参考图那套玫红/粉白闪粉已撤回，颜色与树/爆炸保持一致。

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = max(-mv.z, 0.1);
  // 【清晰度统一】四形态共用同一套点尺寸 / 亮度 / alpha 配平，爱心不再有任何专属视觉处理。
  // 之前的心形专属 heartSize 分级、aHeartShade 亮度场、grainAlpha、focusFade、
  // uHeart alpha 提升与额外闪烁会让同一批粒子在爱心下呈现完全不同的颗粒感，全部撤掉。
  // 只保留星云的 tone 尺寸/亮度（星系盘需要中心亮核），爱心与树/爆炸走 aSize + aGlow。
  float nebSize = (0.070 + 0.085 * pow(aNebulaTone, 2.0)) * (1.0 + 0.30 * starMask);
  float asz = mix(aSize, nebSize, uNebula);
  // uZoom：group.scale 只缩放坐标，不缩放 gl_PointSize；不跟着缩的话缩小视图时
  // 粒子挤在更小面积上、点却一样大，加法混合叠成金雾，清晰度就掉了。
  // 取 sqrt 折中：按 zoom 全幅缩会让发光面积掉太多、画面发暗，开方后既保住颗粒分明度又留住亮度。
  float sizeScale = sqrt(uZoom);
  gl_PointSize = clamp(asz * uPixelRatio * sizeScale * (620.0 / depth) * (1.0 + 0.16 * hb),
                       1.0 * uPixelRatio, 9.0 * uPixelRatio);

  // 灯带/顶星呼吸；心跳瞬间再叠一层整体提亮；树形态的成片高亮由 aGlow 烘焙
  float tw = 0.88 + 0.12 * sin(uTime * (1.1 + aSeed * 1.7) + ph) + uHeartFlash * hb;
  // 036：背景恒星「明暗强制交替」，每次明↔暗过渡耗时 1.0~1.5s 随机（比 034 的快闪慢）。
  // 段边界 B(n) = n*1.25 + starJit(n, aSeed)，段长严格落在 [1.0, 1.5]；
  // 段状态 mod(n,2) 恒 0/1 交替，段内用 smoothstep 从当前状态过渡到相反状态，
  // 所以每颗星一定亮→暗→亮→暗，绝不会一直亮或一直暗。
  // 只乘 alpha（亮度），不碰 pos / gl_PointSize，位置与清晰度配平都不变。
  float st = uTime + ph;                       // ph 让各星起始相位错开，不会整片同步
  float n0 = floor(st / 1.25);
  float n = n0, b0 = n0 * 1.25 + starJit(n0, aSeed);
  if (st < b0) { n = n0 - 1.0; b0 = n * 1.25 + starJit(n, aSeed); }
  float b1 = (n + 1.0) * 1.25 + starJit(n + 1.0, aSeed);
  if (st >= b1) { n += 1.0; b0 = b1; b1 = (n + 1.0) * 1.25 + starJit(n + 1.0, aSeed); }
  float segU = clamp((st - b0) / max(b1 - b0, 0.001), 0.0, 1.0);
  float segState = mod(n, 2.0);
  float starLevel = mix(segState, 1.0 - segState, smoothstep(0.0, 1.0, segU));
  float twinkle = mix(1.0, 0.12 + 1.30 * starLevel, starMask * uNebula);
  float coc = clamp(abs(depth - uFocusDepth) / 22.0, 0.0, 1.0);
  // 树/爆炸/爱心用树空间烘焙的 aGlow（对心形坐标而言是逐粒子随机，不会画出相干等值线）；
  // 星云用中心亮核的 tone 亮度场
  float nebGlow = 0.24 + 0.90 * pow(aNebulaTone, 1.40);
  float glow = mix(aGlow, nebGlow, uNebula);
  // 烟花段是"额外"的时序特效：只在树形态出现（uTree 平滑淡出），
  // 每帧亮度/消散由动态 aFireworkFade 驱动；其余三形态这批粒子完全不可见。
  float fw = step(4.5, aKind);
  float vis = mix(1.0, aFireworkFade * uTree * 1.35, fw);
  vAlpha = clamp(uAlphaBase * (0.52 + glow * 0.72) * tw * twinkle * (1.0 - coc * 0.24) * vis, 0.0, uAlphaMax);
  vKind = aKind; vSeed = aSeed; vGlow = aGlow;
}
`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vColor;
varying float vAlpha, vKind, vSeed, vGlow;
void main(){
  vec2 uv = gl_PointCoord - 0.5;
  // 四形态统一用锐利圆点，爱心不再压成斜亮片；也不做 bokeh 柔化（虚化已被否）
  float d = length(uv);
  if (d > 0.5) discard;
  float edge = 1.0 - smoothstep(0.42, 0.5, d);
  float core = smoothstep(0.48, 0.04, d);
  float a = core * 0.80;
  vec3 c = vColor;   // varying 只读，星芒提亮必须走局部变量
  // 顶星 / 灯带：细十字星芒，只在够大的点上出现
  float spiky = step(2.5, vKind) * step(vKind, 3.01) + step(0.5, vKind) * (1.0 - step(1.01, vKind));
  if (spiky > 0.5) {
    float cross = max(exp(-abs(uv.x) * 42.0), exp(-abs(uv.y) * 42.0)) * smoothstep(0.48, 0.02, d);
    a += cross * 0.28 * spiky;
    c *= 1.0 + cross * 0.30;
  }
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0) * vAlpha * edge);
  #include <colorspace_fragment>
}
`;

export class ParticleSystem {
  constructor() {
    const s = buildShapes();
    this.targets = s.targets;
    this.kind = s.aKind;                 // CPU 目标旋转要跳过顶星段（正五角星始终正对屏幕）
    this.treeSpin = 0;                   // 树自转下放到目标坐标，group.rotation.y 恒 0
    this.nebulaRole = s.aNebulaRole;
    this.bounds = s.bounds;          // 各形态主体包围盒，供 scene.js 算 90% 缩放上限
    this.shape = 'tree';
    this.weights = { tree: 1, burst: 0, nebula: 0, heart: 0 };
    this.spin = 0;                   // 星云累计转角，只在星云形态内累积
    this.nebulaRate = 1;             // 手势左右位置 → 星云中心自转倍率（0.8~1.5）
    this.heartRate = 1;              // 心跳频率 Hz（0.8~2.0，居中 1 = 1s 一下）
    this.heartPhase = 0;             // 累积相位，改频率不跳变
    this._tilt = { c: Math.cos(NEBULA.tilt), s: Math.sin(NEBULA.tilt), f: NEBULA.flatten };
    this._nebCenter = MOTION.nebulaCenter;

    const pos = s.targets.tree.slice();
    this.vel = new Float32Array(COUNT * 3);

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aColor', new THREE.BufferAttribute(s.aColor, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(s.aSize, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(s.aSeed, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(s.aKind, 1));
    geo.setAttribute('aGlow', new THREE.BufferAttribute(s.aGlow, 1));
    geo.setAttribute('aNebulaRole', new THREE.BufferAttribute(s.aNebulaRole, 1));
    geo.setAttribute('aNebulaTone', new THREE.BufferAttribute(s.aNebulaTone, 1));
    // 烟花淡出是唯一逐帧上传的 attribute（其余静态 attribute 与 position 之外都不动）
    this.fw = this._initFireworks();
    this.fadeAttr = new THREE.BufferAttribute(this.fw.fade, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFireworkFade', this.fadeAttr);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 7, 0), 60);

    // reduced-motion 下不搏动，但形态切换与手势照常可用
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1;
    this.motionScale = motion;
    this.uniforms = {
      uTime: { value: 0 }, uPixelRatio: { value: 1 }, uZoom: { value: 1 },
      uAlphaBase: { value: ALPHA.base }, uAlphaMax: { value: ALPHA.max },
      uBurst: { value: 0 }, uNebula: { value: 0 }, uHeart: { value: 0 }, uTree: { value: 1 },
      uHeartPhase: { value: 0 },
      uHeartSqueeze: { value: MOTION.heartSqueeze * motion },
      uHeartThrob: { value: MOTION.heartThrob * motion },
      uHeartFlash: { value: MOTION.heartFlash * motion },
      uHeartCenter: { value: new THREE.Vector2(...MOTION.heartCenter) },
      uFocusDepth: { value: 26 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.geometry = geo;
    this.posAttr = posAttr;
    this.material = mat;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  setShape(name) {
    if (!this.targets[name] || name === this.shape) return false;
    this.shape = name;
    return true;
  }

  setPixelRatio(v) { this.uniforms.uPixelRatio.value = v; }
  /** 点尺寸随 group.scale 同步缩放，保持颗粒/面积比例，缩小视图不叠糊 */
  setZoom(v) { this.uniforms.uZoom.value = v; }
  /** 焦平面跟着相机走：窄屏 _fitCamera() 拉远后景深不能还停在 26 */
  setFocusDepth(z) { this.uniforms.uFocusDepth.value = z; }
  /** 树/爆炸自转量：只作用于「目标坐标」，不转 group，切形态时不会有图层旋转 */
  setTreeSpin(v) { this.treeSpin = v; }
  /** 手势左右挥动的速率倍率：星云中心自转、爱心心跳频率 */
  setRates(r) { this.nebulaRate = r.nebula; this.heartRate = r.heart; }

  /** 诊断：烟花分组、活跃组数、累计发射次数、方向分布 */
  fireworkStats() {
    return {
      particles: COUNT - FIREWORK_START,
      groups: this.fw.groups.length,
      active: this.fw.groups.filter((g) => g.state !== 'idle').length,
      launches: this.fw.launches,
      states: this.fw.groups.map((g) => g.state),
      directions: this.fw.groups.map((g) => (g.side === 1 ? '2点' : '10点')),
      timer: +this.fw.timer.toFixed(2),
      nextSide: this.fw.nextSide === 1 ? '2点' : '10点',
      // 全局单发间隔 + 方向序列，验收「1.5~2.5s 随机一发、严格左右交替」
      intervals: (() => {
        const l = this.fw.launchLog;
        return l.slice(1).map((e, k) => +(e.t - l[k].t).toFixed(2)).slice(-10);
      })(),
      sideSequence: this.fw.launchLog.map((e) => (e.side === 1 ? '2点' : '10点')).slice(-10),
    };
  }

  /** 烟花是独立时序状态机：8 组（每边 4 组）各自 idle → fly → burst → idle，
   *  发射由**一个**全局调度器按 1.5~2.5s 随机间隔派发，每次只放一边且方向严格交替。
   *  坐标每帧直写 position 的末段，不走弹簧；淡出写动态 aFireworkFade。 */
  _initFireworks() {
    const rng = makeRng(606);
    const N = COUNT - FIREWORK_START;
    const fade = new Float32Array(COUNT);
    for (let i = 0; i < FIREWORK_START; i++) fade[i] = 1;   // 非烟花段恒为 1
    const groups = [];
    const G = FIREWORK.groups;
    for (let g = 0; g < G; g++) {
      groups.push({
        start: FIREWORK_START + Math.floor(N * g / G),
        end: FIREWORK_START + Math.floor(N * (g + 1) / G),
        side: g < G / 2 ? 0 : 1,   // 0 = 10 点（左），1 = 2 点（右），每边 4 组缓冲
        state: 'idle', t: 0,
        right: false, angle: 0, speed: 0, life: 0, radius: 0, burstLife: 0, bx: 0, by: 0,
      });
    }
    const arr = () => new Float32Array(COUNT);
    return {
      rng, fade, groups, launches: 0,
      timer: 0.40 + rng() * 0.40,   // 全局单发倒计时，开局稍快出第一发
      nextSide: 0,                  // 0 = 10 点先；每次发射后翻转，严格左右交替
      launchLog: [],        // {side, t} 记录每次发射，供 getInfo 量化节奏
      originY: TREE.starY + TREE.starR,
      flyAngle: arr(), flySpeed: arr(), burstAng: arr(), burstMag: arr(), z: arr(), twinkle: arr(),
    };
  }

  _launch(g, side, time) {
    const fw = this.fw, rng = fw.rng, F = FIREWORK;
    g.state = 'fly'; g.t = 0;
    g.right = side === 1;
    g.angle = (g.right ? F.angleRight : F.angleLeft) + (rng() - 0.5) * 0.28;
    g.speed = F.speed[0] + rng() * (F.speed[1] - F.speed[0]);
    g.life = F.life[0] + rng() * (F.life[1] - F.life[0]);
    g.radius = F.burstRadius[0] + rng() * (F.burstRadius[1] - F.burstRadius[0]);
    g.burstLife = F.burstLife[0] + rng() * (F.burstLife[1] - F.burstLife[0]);
    const s = g.speed * g.life * (1 - 0.18 * g.life);
    g.bx = Math.cos(g.angle) * s;
    g.by = fw.originY + Math.sin(g.angle) * s - 0.5 * F.gravity * g.life * g.life;
    for (let j = g.start; j < g.end; j++) {
      fw.flyAngle[j] = g.angle + (rng() - 0.5) * 0.32;     // 喷射锥角
      fw.flySpeed[j] = g.speed * (0.36 + 0.64 * rng());    // 沿路径拉出尾迹
      fw.burstAng[j] = rng() * Math.PI * 2;                // 爆开的放射方向
      fw.burstMag[j] = Math.pow(rng(), 0.65);
      fw.z[j] = (rng() - 0.5) * 0.5;
      fw.twinkle[j] = rng();
    }
    fw.launches++;
    fw.launchLog.push({ side, t: +time.toFixed(3) });
    if (fw.launchLog.length > 80) fw.launchLog.shift();
  }

  _updateFireworks(dt, time) {
    const fw = this.fw;
    if (this.motionScale === 0) {                          // reduced-motion 不发射
      for (let j = FIREWORK_START; j < COUNT; j++) fw.fade[j] = 0;
      return;
    }
    const p = this.posAttr.array, F = FIREWORK, g0 = fw.originY, grav = F.gravity;

    // 单边单发调度：全局一个倒计时，1.5~2.5s 随机放「一个」烟花，方向严格左右交替。
    // 间隔下限 1.5s > 交替后同一边的两次发射间隔至少 3s，所以每边 4 组缓冲绰绰有余。
    fw.timer -= dt;
    if (fw.timer <= 0) {
      const side = fw.nextSide;
      const g = fw.groups.find((q) => q.side === side && q.state === 'idle');
      if (g) {
        this._launch(g, side, time);
        fw.nextSide = 1 - side;   // 严格交替：10 点 → 2 点 → 10 点 → …
        fw.timer = F.intervalMin + fw.rng() * (F.intervalMax - F.intervalMin);
      } else {
        fw.timer = 0.08;          // 该边四组都忙（理论不会发生），下一帧重试
      }
    }

    for (const g of fw.groups) {
      if (g.state === 'idle') {
        for (let j = g.start; j < g.end; j++) fw.fade[j] = 0;
        continue;
      }
      g.t += dt;
      if (g.state === 'fly') {
        const t = g.t, drag = 1 - 0.18 * t, f = Math.max(0, 1 - t / g.life);
        for (let j = g.start; j < g.end; j++) {
          const s = fw.flySpeed[j] * t * drag, a = fw.flyAngle[j], i3 = j * 3;
          p[i3] = Math.cos(a) * s;
          p[i3 + 1] = g0 + Math.sin(a) * s - 0.5 * grav * t * t;
          p[i3 + 2] = fw.z[j] * (0.4 + t);
          fw.fade[j] = (0.35 + 0.65 * f) * (0.72 + 0.28 * Math.sin(time * 22 + fw.twinkle[j] * 43));
        }
        if (t >= g.life) { g.state = 'burst'; g.t = 0; }
      } else {
        const t = g.t, k = 1 - Math.exp(-t / 0.16), f = Math.max(0, 1 - t / g.burstLife);
        for (let j = g.start; j < g.end; j++) {
          const r = g.radius * fw.burstMag[j] * k, a = fw.burstAng[j], i3 = j * 3;
          p[i3] = g.bx + Math.cos(a) * r;
          p[i3 + 1] = g.by + Math.sin(a) * r - 0.5 * grav * 0.55 * t * t;
          p[i3 + 2] = fw.z[j] * k * 1.6;
          fw.fade[j] = f * (0.35 + 0.65 * f) * (0.62 + 0.38 * Math.sin(time * (13 + fw.twinkle[j] * 20) + fw.twinkle[j] * 43));
        }
        if (t >= g.burstLife) {
          g.state = 'idle';   // 下一次发射由所属边的调度器决定，组本身不再自定节奏
          for (let j = g.start; j < g.end; j++) fw.fade[j] = 0;
        }
      }
    }
  }

  /** 半隐式欧拉弹簧积分：欠阻尼留过冲回弹，形态切换不瞬移 */
  update(dt, time) {
    const d = Math.min(dt, SPRING.maxDt);
    const k = SPRING.stiffness, c = SPRING.damping;
    const target = this.targets[this.shape];
    const p = this.posAttr.array, v = this.vel;

    // 星云自转：只对「目标坐标」做绕亮核中心的刚性旋转（屏幕 → 圆盘本地 → 2D 旋转 → 投影回屏幕）。
    // spin 只在星云形态内累积，切入从 0 起、切出清零：切进星云只有弹簧直接聚集，
    // 切到爱心也不会有绕 Z 轴回旋；弹簧始终追随旋转中的目标，稳定后粒子绕中心流动。
    // 背景星点 role≥3 不参与，深空星场保持静止。
    const rotating = this.shape === 'nebula' && this.motionScale > 0;
    // 手势往右加速、往左减慢（0.8~1.5 倍），方向始终是逆时针
    this.spin = rotating ? this.spin + dt * MOTION.nebulaSpin * this.motionScale * this.nebulaRate : 0;
    const cs = Math.cos(this.spin), sn = Math.sin(this.spin);
    const ct = this._tilt.c, st = this._tilt.s, fl = this._tilt.f;
    const ccx = this._nebCenter[0], ccy = this._nebCenter[1];
    const role = this.nebulaRole;
    // 029：只有树自转，和星云自转一样做在「目标坐标」上，而不是转整个 group。
    // 爆炸恢复上一版的球面漂浮（shader 侧 uBurst 低频 drift），不做绕 Y 刚体旋转。
    // 跳过顶星段（KIND.STAR）→ 正五角星始终尖朝上、正对屏幕；烟花段本就不走弹簧。
    const treeSpin = this.shape === 'tree' ? this.treeSpin : 0;
    const tcs = Math.cos(treeSpin), tsn = Math.sin(treeSpin);
    const kind = this.kind;

    const n = FIREWORK_START * 3;   // 烟花段不走弹簧，坐标由 _updateFireworks 每帧直写
    for (let i = 0, idx = 0; i < n; i += 3, idx++) {
      let tx = target[i], ty = target[i + 1], tz = target[i + 2];
      if (rotating && role[idx] < 2.5) {
        const dx = tx - ccx, dy = ty - ccy;
        const lx = dx * ct + dy * st;
        const ly = (-dx * st + dy * ct) / fl;
        const rx = lx * cs - ly * sn, ry = lx * sn + ly * cs;
        tx = ccx + rx * ct - ry * fl * st;
        ty = ccy + rx * st + ry * fl * ct;
      }
      if (treeSpin !== 0 && kind[idx] !== KIND.STAR) {
        const rx = tx * tcs + tz * tsn;
        tz = -tx * tsn + tz * tcs;
        tx = rx;
      }
      v[i]     += ((tx - p[i])     * k - v[i]     * c) * d;
      v[i + 1] += ((ty - p[i + 1]) * k - v[i + 1] * c) * d;
      v[i + 2] += ((tz - p[i + 2]) * k - v[i + 2] * c) * d;
      p[i]     += v[i]     * d;
      p[i + 1] += v[i + 1] * d;
      p[i + 2] += v[i + 2] * d;
    }
    this._updateFireworks(dt, time);
    this.posAttr.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;

    const lerp = 1 - Math.exp(-dt / 0.18);
    for (const key in this.weights) {
      this.weights[key] += ((key === this.shape ? 1 : 0) - this.weights[key]) * lerp;
    }
    // 心跳相位按当前频率累积（1~2 Hz），改频率不会让 lub-dub 相位跳变
    this.heartPhase = (this.heartPhase + d * this.heartRate * this.motionScale) % 1;
    this.uniforms.uHeartPhase.value = this.heartPhase;
    this.uniforms.uTime.value = time;
    this.uniforms.uBurst.value = this.weights.burst;
    this.uniforms.uNebula.value = this.weights.nebula;
    this.uniforms.uHeart.value = this.weights.heart;
    this.uniforms.uTree.value = this.weights.tree;
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
