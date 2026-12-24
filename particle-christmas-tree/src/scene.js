import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BLOOM, EXPOSURE, QUALITY, VIEW, SWING } from './config.js';
import { ParticleSystem } from './particles.js';

/** 029 单向倍率：swing=0 → 1 倍；右半线性到 max，左半线性到 min，方向永不反转 */
const rateOf = (s, min, max) => 1 + (s >= 0 ? max - 1 : 1 - min) * s;

export class XmasScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.renderScale = Math.min(window.devicePixelRatio || 1, QUALITY.dprCap);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.renderScale);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(0x000000, 1);
    // 不做 ACES/Reinhard：加色混合下 tone mapping 会把暖金压成灰白，核心金色靠单点亮度和 alpha 限幅来保
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 220);
    this.camera.position.set(0, 9.2, 26);
    this.camera.lookAt(0, VIEW.centerY, 0);
    this._fitCamera();

    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.particles = new ParticleSystem();
    this.particles.setPixelRatio(this.renderScale);
    this.group.add(this.particles.points);

    // Bloom 只放行超过阈值的高亮点（灯带/顶星/装饰球），普通暖金枝叶维持原色
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        BLOOM.strength, BLOOM.radius, BLOOM.threshold,
      );
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    } catch (err) {
      console.warn('[bloom] 后处理不可用，回退直接渲染：', err);
      this.composer = null;
    }

    this.rotation = 0;
    this.rotationInput = 0;   // 目标 swing（手掌左右偏移）
    this.swing = 0;           // 阻尼后的 swing，驱动四形态速率倍率
    this.rates = { spin: 1, nebula: 1, heart: 1 };   // 029：居中一律 1 倍 / 1Hz
    this.zoom = Math.min(1, this._zoomLimit());
    this.targetZoom = this.zoom;
    // 开局就把主体中心对齐视线中心，避免第一帧出现平移
    const b0 = this.particles.bounds[this.particles.shape];
    this._centerX = -this.zoom * (b0.minX + b0.maxX) / 2;
    this._centerY = VIEW.centerY - this.zoom * (b0.minY + b0.maxY) / 2;
    this.group.position.set(this._centerX, this._centerY, 0);
    this.autoRotate = !this.reduced ? SWING.spinBase : 0;
    this._last = performance.now();
    this._elapsed = 0;
    this._fpsAcc = 0; this._fpsFrames = 0; this._fps = 0;

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this._onVis = () => { this._last = performance.now(); };
    document.addEventListener('visibilitychange', this._onVis);
    this._loop = this._loop.bind(this);
    this._raf = requestAnimationFrame(this._loop);
  }

  _fitCamera() {
    // 窄屏拉远保住整棵树/整颗爱心的构图
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const need = Math.max(16.0 / Math.tan(vFov / 2), 20.0 / Math.tan(hFov / 2)) * 0.5;
    const z = Math.max(26, need);
    this.camera.position.set(0, 9.2, z);
    this.camera.lookAt(0, VIEW.centerY, 0);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._fitCamera();
    this.renderScale = Math.min(window.devicePixelRatio || 1, QUALITY.dprCap);
    this.renderer.setPixelRatio(this.renderScale);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.renderScale);
    this.composer?.setSize(w, h);
    this.particles.setPixelRatio(this.renderScale);
  }

  /** 当前形态下的缩放上限：主体长/宽 ≤ 屏幕对应维度的 80%（VIEW.fraction）。
   *  配合 _loop 的居中补偿，主体中心始终在视线中心，因此 80% 尺寸 = 上下左右各留 10% 边距。
   *  主体包围盒取 0.5%~99.5% 分位（几乎纳入全部粒子、星云排除全屏背景星点）。
   *  发散形态在 1 倍下本就飞出画面，上限锁 1 不放大也不强行缩小默认构图。 */
  _zoomLimit() {
    const shape = this.particles.shape;
    const b = this.particles.bounds?.[shape];
    if (!b) return VIEW.maxZoom;
    const halfH = this.camera.position.z * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const halfW = halfH * this.camera.aspect;
    // 透视修正：靠近相机的粒子投影比 z=0 平面更大，不修正会低估屏幕占比（树的顶星/星尘就贴边）
    const near = Math.max(1, this.camera.position.z - (b.maxAbsZ || 0));
    const persp = this.camera.position.z / near;
    const w = Math.max(0.001, (b.maxX - b.minX) * persp), h = Math.max(0.001, (b.maxY - b.minY) * persp);
    let fit = VIEW.safety * Math.min(VIEW.fraction * 2 * halfW / w, VIEW.fraction * 2 * halfH / h);
    if (shape === 'burst') fit = Math.max(VIEW.burstCap, fit);
    return Math.max(VIEW.minZoom, Math.min(VIEW.maxZoom, fit));
  }

  setRotationInput(v) { this.rotationInput = THREE.MathUtils.clamp(v, -1, 1); }
  setZoom(v) { this.targetZoom = THREE.MathUtils.clamp(v, VIEW.minZoom, this._zoomLimit()); }
  resetZoom() { this.targetZoom = Math.min(1, this._zoomLimit()); }
  get fps() { return this._fps; }

  _loop() {
    this._raf = requestAnimationFrame(this._loop);
    if (document.hidden) { this._last = performance.now(); return; }
    const now = performance.now();
    const dt = Math.min((now - this._last) / 1000, 0.05);
    this._last = now;
    this._elapsed += dt;

    // 【图层永不旋转】旧版进入平面形态时用 0.5s 阻尼把累积 rotation 拉回 0，
    // 而 group.rotation.y 直接跟随 rotation → 切星云时整个 Points 图层绕 Y 转回来，
    // 用户看到的就是「整个图层的旋转」，不是粒子重组。现在把自转下放到 CPU 弹簧目标坐标：
    // group.rotation.y 恒 0，rotation 不再归零、也不作用于 group，只作为树形态目标的旋转量。
    // 切任意形态时 target 直接换成另一组预计算坐标，弹簧把粒子逐个拉过去 = 渐变重组。
    // 【029 左右位置 → 单向速率倍率】手掌偏移经 0.18s 阻尼得 swing[-1,1]，不再控制方向：
    // 居中 1 倍、最右 1.5 倍（爱心 2 倍）、最左 0.8 倍。爆炸不参与，保持球面漂浮。
    this.swing += (this.rotationInput - this.swing) * (1 - Math.exp(-dt / SWING.smooth));
    const s = this.swing;
    this.rates.spin = rateOf(s, SWING.spinMin, SWING.spinMax);
    this.rates.nebula = rateOf(s, SWING.nebulaMin, SWING.nebulaMax);
    this.rates.heart = rateOf(s, SWING.heartMin, SWING.heartMax);
    // 树自转恒正向，只作用在 CPU 弹簧的「目标坐标」上，group.rotation.y 恒 0，
    // 所以切形态依旧是粒子渐变重组，不会出现整个图层旋转。
    this.rotation = (this.rotation + this.autoRotate * this.rates.spin * dt) % (Math.PI * 2);
    this.particles.setTreeSpin(this.rotation);
    this.particles.setRates(this.rates);
    // 形态/窗口变化后重新收敛缩放目标，保证任何时候都不突破当前形态的 90% 上限
    this.targetZoom = Math.min(this.targetZoom, this._zoomLimit());
    this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-dt / 0.24));
    this.group.scale.setScalar(this.zoom);
    this.particles.setZoom(this.zoom);        // 点尺寸跟随缩放，缩小后颗粒不叠糊
    // 居中补偿：group.scale 以原点为中心，而主体中心并不在屏幕中心，
    // 不补偿的话长宽合规也会顶出上下边界（树/爱心就是这样突破屏幕的）。
    // 0.18s 指数阻尼与形态权重同步，切换形态不会瞬移。
    const b = this.particles.bounds[this.particles.shape];
    if (b) {
      const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
      const tcx = -this.zoom * cx, tcy = VIEW.centerY - this.zoom * cy;
      const lerp = 1 - Math.exp(-dt / 0.18);
      this._centerX += (tcx - this._centerX) * lerp;
      this._centerY += (tcy - this._centerY) * lerp;
      this.group.position.set(this._centerX, this._centerY, 0);
    }
    this.particles.setFocusDepth(this.camera.position.z);   // 景深焦平面跟随相机距离
    this.particles.update(dt, this._elapsed);

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);

    this._fpsAcc += dt; this._fpsFrames++;
    if (this._fpsAcc > 0.6) { this._fps = Math.round(this._fpsFrames / this._fpsAcc); this._fpsAcc = 0; this._fpsFrames = 0; }
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
    this.particles.dispose();
    this.composer?.dispose?.();
    this.renderer.dispose();
  }
}
