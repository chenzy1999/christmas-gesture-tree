# 粒子圣诞树 · 手势交互

纯前端 Vite + Three.js + MediaPipe Tasks Vision。**24000 粒子**在单个 `BufferGeometry` + `Points` + `ShaderMaterial`（`AdditiveBlending`）里预计算四形态目标坐标，用弹簧积分过渡；纯黑背景四角干净，暖金橙金锥体树、螺旋灯带、红蓝白装饰球、金色五角星与星芒，UnrealBloomPass 辉光但核心保持金色不洗白。

035 起**左下角直接常驻一个使用说明框**（不再有「使用说明」胶囊），底部控制胶囊保留；进入全屏后按 `H` 隐藏所有界面，退出全屏自动恢复常驻；手势识别运行时画面上不显示任何参数文字。

---

## 1. 直接运行

```bash
cd particle-christmas-tree
npm install
npm run dev          # http://127.0.0.1:5174/
```

其他命令：

```bash
npm run build        # 产出 dist/（含全部离线 wasm 与模型）
npm run preview      # 预览 dist/，同样在 127.0.0.1:5174
```

> 摄像头必须走 `http://127.0.0.1` 或 `https`（浏览器安全上下文），`file://` 会被拦。`vite.config.js` 里已固定 `host: 127.0.0.1`。
> `dist/` 的 wasm / 模型用的是 `/mediapipe/...`、`/models/...` 绝对路径，部署时请从**站点根路径**提供静态文件。

**离线**：`public/mediapipe/wasm/`（tasks-vision 1.2.3 运行库，约 30 MB）+ `public/models/hand_landmarker.task`（7.8 MB）+ `public/mediapipe/vision_bundle.mjs` 全部本地副本，不访问任何 CDN；装好依赖后断网可跑。`@mediapipe/tasks-vision@1.2.3` 在 `package.json` 里锁定版本，运行时从 public 本地副本加载。

---

## 2. 交互

| 动作 | 效果 |
| :--- | :--- |
| **握拳** | → 圣诞树 |
| **露出掌心**（五指张开） | → 爆炸 |
| **V 字 / 剪刀手**（食指中指伸展张开、其余收拢） | → 星云 |
| **拇指与食指交错比心**（上方两根交叉成 X、指尖分开，中/无名/小指收拢） | → 爱心 |
| 手掌左右位置 | **029 只调快慢、不控方向**：圣诞树 / 星云居中 1 倍速、最右 1.5 倍、最左 0.8 倍；爱心居中 1s 震动一下、最右 2 倍（2Hz）、最左 0.8 倍（0.8Hz）；爆炸不旋转，保持球面漂浮。One Euro 滤波 + 死区 + 0.18s 阻尼 |
| 手靠近 / 远离 | 缩放（掌宽估计距离）；上限由当前形态主体包围盒动态计算，长宽各不超过屏幕 80%，且缩放时主体自动居中 |
| 手离开画面 | 缩放恢复默认、旋转归零 |
| `1 / 2 / 3 / 4` / 胶囊四形态按钮 | 手动切换圣诞树 / 爆炸 / 星云 / 爱心（当前形态按钮高亮） |
| `F` / 胶囊「全屏」 | 浏览器全屏显示（进入时缩放回适配视图）；权限被拒时降级为纯画布沉浸视图 |
| `C` / 胶囊「开启手势」「关闭手势」 | 开关摄像头手势，按钮文案随状态同步 |
| `H` | **仅全屏 / 沉浸视图下有效**：隐藏 / 恢复说明框、控制胶囊、诊断、预览；非全屏按下不生效 |
| 退出全屏 | 自动清掉 `body.clean`，说明框与控制胶囊恢复常驻显示 |
| `D` / `?debug=1` | 手势判据诊断面板，**仅在手势未开启时**可用；真机调阈值用 console `window.particleTree.setDiag(true)` 强制打开 |

**035 UI（说明框常驻 + 全屏 H 隐藏 + 退出恢复）**：
- 初始化即 `document.body.classList.add('info-show')` 且**不再移除**：左下 `#info-panel` 说明框、底部 `#dock` 控制胶囊（四形态 / 全屏 / 开关手势）全部常驻显示。**035 删掉了 `#info-pill`「使用说明」胶囊**（HTML 节点与 CSS 规则一起删），`#info-panel` 从「胶囊上方的 `position:absolute` 浮层」改成 `#info-wrap` 里的 `position:static` 内容，直接贴在左下 (20,588,268,292)。031 的 hover/点击/`I` 显隐切换、`info-pinned`、`suppress`、180ms 宽限早已取消，非全屏下这些操作都不改变显隐。
- **隐藏唯一入口**：`H` 走 `toggleHideUI()`，只有 `immersiveActive()`（`document.fullscreenElement` 或 `F` 降级沉浸视图 `immersiveFallback`）为真时才切 `body.clean`；`body.clean .ui, body.clean .ui *` 的 `!important` 盖过 `info-show`，一次隐藏说明框 / 控制胶囊 / 诊断 / 预览。再按 `H` 可在全屏内恢复显示。
- **退出全屏自动恢复**：`fullscreenchange` 在退出时 `immersiveFallback=false` + `restoreUI()` 清 `body.clean`，说明框与控制胶囊立即恢复常驻；进入全屏分支也调 `restoreUI()`，保证刚进全屏时界面仍在（按 `H` 才隐藏）。`F` 权限被拒的降级沉浸视图仍可用 `F` 退出并恢复。
- **说明文案**（用户要求把规则写进使用说明）：keys 四行「非全屏说明框与控制胶囊常驻」「全屏后按 H 隐藏，退出全屏自动恢复」「1 / 2 / 3 / 4 切换形态」「C 手势识别　F 全屏　H 隐藏界面」，C/F/H 仍在同一行。**038**：标题「使用说明」旁用弱化括号注明「（全屏模式下按 H 隐藏）」，`.note` 用 `10px / rgba(255,220,170,.48) / letter-spacing:0`，不与主标题抢视觉。
- **手势识别时画面纯净**：`gestures.js` 删掉每帧 `onStatus('手势 X · 确认 n/3')` 与模型就绪提示；`main.js` 的 `setStatus()` 在 `gestures.running` 时不写任何文字，非运行态的一次性提示 3.5s 自动清空；`onRunningChange(true)` 强制 `setDiag(false)` 并清空 `#diag` 与状态行，`D` 键在运行时无效（即便带 `?debug=1`）。想看真机参数显式在 console 调 `setDiag(true)`，`onDiagnostics` 用 `diagForced` 放行；`setDiag(false)` 收起。
- `_fail()` 调整顺序为「先 `running=false` + `onRunningChange(false)` 再 `onStatus(msg)`」，否则权限/超时等兜底提示会被运行态的纯净策略吞掉。
- `body.clean .ui, body.clean .ui *` 用 `!important` 盖过 `info-show` 的高特异性规则，`H` 能真正隐藏全部 UI；窄屏（≤640px）`#dock` 移到顶部居中两行，避免压住左下的说明框。不开摄像头也能完整玩四形态。

---

## 3. 粒子系统（`src/particles.js` + `src/shapes.js`）

**一次 draw call**：`COUNT = 24000`（为星云全屏星场加密），单个 `THREE.Points`，`position` 用 `DynamicDrawUsage` 每帧上传；静态 attribute 为 `aColor / aSize / aSeed / aKind / aGlow / aNebulaRole / aNebulaTone`（无形态专属的颗粒/亮度 attribute，四形态共用一套配平）；唯一逐帧上传的额外 attribute 是烟花淡出 `aFireworkFade`。

角色分段（`aKind`）：枝叶 58% / 螺旋灯带 12% / 红蓝白装饰球 10% / 顶星与星芒 3.5% / 细星尘 16.5%。颜色以 `#c96a18 → #ff9d3c → #ffc45c` 暖金橙金为主，装饰球按 42% 红 / 36% 蓝 / 22% 白穿插。

**成片高亮**：亮度不是按索引随机，而是 `bakeGlow()` 在**树形态空间坐标**上算螺旋带 + 低频斑块：

```
band  = 0.5 + 0.5*sin(ang*3 + h*17 - r*0.4)
patch = 0.5 + 0.5*sin(ang*6 - h*9 + 1.2)
g     = 0.26 + 1.42*pow(0.68*band + 0.32*patch, 1.65)
```

相邻粒子亮度接近 → 一大片一大片的明暗层次，`aGlow` 驱动树/爆炸/爱心的 alpha 与闪烁（对心形坐标而言是逐粒子随机，不会画出相干等值线）；只有星云另用 `aNebulaTone` 的中心亮核亮度场。

**四形态目标坐标（启动时一次性预计算）**

| 形态 | 构造 |
| :--- | :--- |
| 圣诞树 | 侧面积均匀采样 `v = 1 - sqrt(1-u)`（密度 ∝ r(y)），角度均匀 + 体积填充 `r = R*(1-v)^0.92 * (0.28+0.80*rand^0.72)` → 密实圆锥；主螺旋灯带、18 个装饰球球心；**正五角星顶星**：外顶点 `π/2 + k·π/5`（尖朝上）、内外半径比 `1/φ² = 0.382`，XY 平面朝屏幕 + 左右对称的 5 条星芒（左水平/左上/正上/右上/右水平，024 补齐左侧水平） |
| 爆炸 | 球面均匀方向 `u=rand*2-1, φ=rand*2π`，三层半径 9.6 / 14.4 / 20.2 + 高斯抖动，shader 侧低频漂浮 |
| 星云 | **032 起不是硬截断椭圆**：带长尾外晕的不规则倾斜盘（`tilt 0.72 / flatten 0.34`）。13% 暖白核球 / 55% 两条对数旋臂 + 均匀盘（其中约 20% 走指数长尾外晕）/ 6% 内侧暗尘埃 / 26% 背景星点（末 6% 是烟花段、星云下不可见，实际可见 20% ≈ 4800 颗，032 前只有 1440 颗）。边缘柔化四件事：主体上限收小、外晕 `rr = 9 + 3.5·(-ln(1-0.955u))` 密度连续衰减到约 20、短轴叠多频角度起伏打散椭圆、`tone` 径向淡出让外缘变暗变小偏暗灰蓝。背景星点按 `spanX 28 × spanY 19` 矩形均匀铺满全屏，另有一小撮右下伴星系。**036：背景恒星明暗强制交替、位置固定** —— 段边界 `B(n) = n·1.25 + starJit(n, aSeed)`，`starJit ∈ [-0.125,0.125]` 由 `(段号, aSeed)` 哈希决定，段长严格 `1.0~1.5s`；段状态 `mod(n,2)` 恒 0/1 交替，段内 `smoothstep` 从当前状态过渡到相反状态，所以每颗星都是亮→暗→亮→暗，绝不一直亮或一直暗，完整明暗周期 `2~3s`（比 034 的随机快闪慢）。`twinkle = mix(1.0, 0.12+1.30·starLevel, starMask*uNebula)` 乘 `vAlpha`，只调亮度不碰 `pos` / `gl_PointSize`，也不需要逐帧上传状态；`drift` 与 CPU 目标旋转都排除 `role>=2.5`，所以恒星原地不动，只有星云盘气体有极缓漂浮，与爆炸形态 `uBurst*0.62` 的整团球面漂移明确区分。配色为仙女座蓝盘/旋臂 + 暖橙核晕 + 暖白亮核（014 从暖金橙金回退）。CPU 弹簧的**目标坐标**绕亮核中心刚性旋转（`nebulaSpin 0.12 rad/s`（037 减半，约 52s 一圈），圆盘本地坐标 → 2D 旋转 → 投影回盘），长轴固定、粒子沿盘流动；外晕跟随自转，背景星点不参与 |
| 爱心 | 隐函数拒绝采样全域均匀填充 97.5% + 收净的毛边 2.5%，每个 XY 点只取一个 z → 投影密度处处均匀、无中心暗洞、无厚度等值线，体积感来自前后厚度而非粒子数（饱满度、均匀性保持）。**019：宽/高 0.88 → 1.20**（`SX 20.2 / SY 16.8`，左右更宽、上下更短），颜色沿用 `aColor` 暖金橙金。**清晰度与另外三形态完全一致**：撤掉 `aHeartGrain` 颗粒分级、`aHeartShade` 亮度场、心形专属 `heartSize / grainAlpha / focusFade / uHeart alpha 提升 / 额外闪烁`，爱心直接走公共的 `aSize + aGlow + uAlphaBase + FRAG 锐利圆点`；心跳（位置/亮度双脉冲）保留，但不改点尺寸与 alpha 配平 |

**弹簧积分（不瞬移）**：CPU 侧半隐式欧拉，`stiffness 135 / damping 17.0`（欠阻尼，留一点过冲回弹），每帧 `v += ((target-pos)*k - v*c)*dt; pos += v*dt`；`dt` clamp 0.033 防切后台后跳变。形态权重另做 0.18s 指数阻尼，驱动漂浮 / 染色 / 闪烁，与坐标过渡同步。星云自转放在「读取目标坐标」这一步：只对目标做刚性旋转，形状本身仍是启动时预计算，不重算、不加 draw call。

> **响应延迟调优（已落地）**：原 `58 / 9.6` 弹簧 + 0.28s 权重阻尼在手势切换时主观上「慢半拍」，把刚度提到 135、阻尼同步提到 17.0（保持欠阻尼比、不变成过冲乱晃），权重阻尼收快到 0.18s；配合状态机 3 帧确认 + 450ms 冷却、帧泵 25ms，端到端形态切换落在 4~12ms 触发 + 约 0.3s 收敛。

**辉光但不洗白**：`NoToneMapping`（ACES/Reinhard 会把加色暖金压成灰白）+ `SRGBColorSpace`；`EffectComposer: RenderPass → UnrealBloomPass → OutputPass`。按「① 每点 alpha（`ALPHA.base 0.62 / max 0.92`）→ ② Bloom 阈值（`0.68`，只放行灯带/顶星/成片高亮）→ ③ 曝光（`1.0`，不动）」的顺序配平。核心是 `#ff9d3c` 这类 R≫G≫B 的橙金，即使加色饱和也停在橙金而不是白；白色只来自少量装饰球与顶星星芒。

**旋转与缩放边界**：`group.rotation.y` **恒为 0**，图层永远不整体旋转。旧版把累积 `rotation` 以 0.5s 阻尼拉回 0 而 `group.rotation.y` 直接跟随，切星云时整个 Points 图层会绕 Y 转回来（用户说的「整个图层的旋转」）；021 起自转统一**下放到 CPU 弹簧目标坐标**：`scene._loop` 每帧 `setTreeSpin(rotation)`，`ParticleSystem.update()` 只在 `shape==='tree'` 时对目标做绕 Y 刚性旋转（跳过顶星段）；029 起爆炸恢复球面漂浮，不做任何刚体旋转。`rotation` 不再归零、也不作用于 group。切任意形态只是把 target 换成另一组预计算坐标，弹簧把粒子逐个拉过去 = **渐变重组**，不是图层变换。顶星段跳过该旋转，所以树转到任何角度顶星都正对屏幕。星云的绕中心旋转**同样只在 CPU 弹簧目标上做**：`spin` 仅在 `shape==='nebula'` 时累积，切入从 0 起、切出清零，所以切进星云是弹簧直接聚集、切到爱心也没有任何绕 Z 轴回旋（shader 无 `uSpin`）。缩放上限由 `scene.js _zoomLimit()` 按 `shapes.js` 的主体包围盒（0.5%~99.5% 分位，星云排除背景星点与 032 长尾外晕）算 `safety × 0.8 × 屏幕长宽 / (主体长宽 × 透视放大)`；`_loop` 同时做**居中补偿**（把主体中心对齐视线中心），否则长宽合规也会因位置偏移顶出上/下边界 —— 树和爱心就是这样突破屏幕的。`safety 0.94` 是 Bloom 光晕与分位外离群粒子的实测校准。发散形态 1 倍下已超 80% 时上限锁 1，不强行缩小默认构图。
**爱心朝向与清晰度**：021 起 `group.rotation.y` 恒 0、摇摆已删，爱心正面恒正对屏幕朝外（法线 +Z 指向相机）；旧版 `rotation * (1 - weights.heart)` 的 Y 旋转已随图层旋转一起移除。`group.scale` 只缩放坐标、不缩放 `gl_PointSize`，因此新增 `uZoom` 让点尺寸跟随缩放；取 `sqrt(uZoom)` 折中（全幅缩会掉亮度、不缩会叠成金雾），缩小视图时颗粒仍分明。**019 起爱心不再有任何形态专属的 `gl_PointSize` / brightness / alpha 分支**，`uZoom` 与 `uFocusDepth` 的 `coc` 是四形态公共项，所以四个形态的单点尺寸、亮度与锐利度来自同一套公式；心形只保留心跳的位置/亮度脉冲。

**树尖正五角星与烟花（020 引入 / 021 调节奏）**：
- **顶星**：`buildTree()` 的 STAR 段改成标准正五角星 —— 5 个外顶点位于 `π/2 + k·2π/5`（第一个在正上方，尖朝上），内半径/外半径 = `0.382`，60% 粒子贴 10 条边让轮廓锐利、其余向中心填金粉；不再做「3 个绕 Y 朝向叠加」，只在 XY 平面朝屏幕。
  - **024 补齐左侧水平星芒**：旧星芒方向只有 `0/45/90/135°`（右水平/右上/正上/左上），右侧水平有光线、左侧水平缺一条。改成 `SPARK_DIRS = [π, 3π/4, π/2, π/4, 0]` 五方向按命中顺序确定性轮转，星芒占比 `10%→12%` 保持每条约 20 粒；`sparkMask` 标记左右水平星芒，`symmetrizeStarSparks()` 在 `bakeGlow()` 之后把两者的 `aSize / aColor / aGlow / aSeed` 一一配对镜像，消除静态 attribute 与空间亮度场造成的左右亮度差（实测由 3.0 倍收敛到 1.6~1.8 倍，剩余为 len 随机落点与星体光晕，视觉已对称）。
- **正对屏幕（021 改法）**：树自转在 CPU 侧只旋转「非顶星」的目标坐标（`kind[idx] !== KIND.STAR`），顶星段跳过、烟花段不走弹簧，两者天生正对屏幕；不再需要 020 的 `uFacing` shader 反向补偿。实测树转到 182° 时，枝叶粒子绕 Y 从 `(-2.11, 2.89, -0.88)` 转到 `(1.10, 2.81, 2.03)`，顶星粒子仍停在 `(-0.49, 14.85, -0.01)`。
- **烟花粒子**：末尾 6%（`FIREWORK_START` 之后 1440 粒）专供烟花，`aKind = 5`（`KIND.FIREWORK`）。静态 attribute 由 `bakeFirework()` 在 `bakeGlow()` 之后写入，避免树空间亮度场把彩色乘出偏色：**红黄蓝绿紫**五色按组分配主色（每组 72% 主色 + 28% 混色）、`aSize` 0.0825~0.405（023 按 1.5 倍放大，仍拉开 5 倍点大小差；屏幕约 1.8~9.0px）。这段粒子不走弹簧，`ParticleSystem._updateFireworks()` 每帧直写 `position` 末段坐标与动态 `aFireworkFade`（唯一逐帧上传的额外 attribute）；`computeBounds()` 排除它们，所以 80% 缩放上限与居中补偿不受影响；`vAlpha` 乘 `uTree`，**其余三形态完全不可见**。
- **状态机与节奏（022）**：8 组按边分成两阵营（10 点 4 组 / 2 点 4 组），各自 `idle → fly → burst → idle`；**一个全局调度器** `timer` 到点只从 `nextSide` 阵营挑一个空闲组放「一发」，然后翻转 `nextSide` → **严格左右交替**（10 点 → 2 点 → 10 点 → …），并重设 `1.5 + U*1.0`（`FIREWORK.intervalMin/intervalMax` = **1.5~2.5s 随机**）。同一时刻最多一发；间隔下限 1.5s 大于交替后同一边的间隔（≥3s），每边 4 组缓冲绰绰有余。方向由阵营固定为 **10 点钟 150°** 或 **2 点钟 30°**（±0.14 rad 抖动）、`speed 6.5~11.2`、`life 0.50~0.92s`、爆开**半径** `1.95~4.8`（023 按 1.5 倍放大；不是直径，屏幕直径约 132~326px）、`burstLife 0.65~1.25s`；从顶星尖 `(0, starY+starR)` 出发，喷射段带重力/阻力抛物线 + 尾迹，末端按 `1-exp(-t/0.16)` 放射爆开并缓慢下落淡出。`launchLog` 记录每次发射，供 `getInfo().fireworks` 的 `intervals`（全局单发间隔）/ `sideSequence`（方向序列）/ `nextSide` 量化节奏；`reduced-motion` 下不发射。
- 全部在原有单个 `Points`、单次 draw call 内完成，没有新增渲染对象；`getInfo().fireworks` 返回分组数、活跃组、累计发射次数与方向分布，便于验收。

---

## 4. 手势（`src/gesture-state.js` / `gestures.js` / `one-euro.js` / `public/hand-worker.js`）

- **离线识别**：`HandLandmarker` (`runningMode: VIDEO`, `numHands: 1`) 跑在 module Worker；`FilesetResolver.forVisionTasks('/mediapipe/wasm')` + `/models/hand_landmarker.task`。GPU delegate 失败自动回退 CPU。
- **Worker 兼容坑（已修）**：tasks-vision 1.2.3 的 FilesetResolver 靠经典脚本注入把 `ModuleFactory` 挂到 `self`，module Worker 里 `importScripts` 不可用，会报 `ModuleFactory not set.`。Worker 先 `fetch` + 间接 `eval` 求值 `vision_wasm_internal.js`，再给 `importScripts` 空实现。
- **帧泵**：`FRAME_INTERVAL 25ms`（上限 ~40fps，实际以 Worker 回传为准），busy 标志防堆积，`createImageBitmap(video)` 用 transfer 转移并在 `finally` 里 `close()`；`detectForVideo` 时间戳严格递增。

**尺度处理（真机适配关键）**：MediaPipe 的 x 归一化到图像宽、y 归一化到图像高，两者尺度不同，直接 `hypot(dx,dy)` 会把所有距离算歪。`analyze(lms, aspect)` 先把 x 乘 `videoWidth/videoHeight` 统一尺度，之后**所有判据都用「/ 掌宽」的无量纲比值**，手离镜头远近不影响分类。

**伸指判据**：`tipPalm = 指尖到掌心距离 / 掌宽`。伸展 = `tipPalm > 1.05` 且 `tipPalm > pipPalm * 1.18`；收拢 = `tipPalm < 0.90`。中间留灰区避免临界抖动。
> **踩坑（真机四种手势全部识别不出来的根因）**：最初用 `dist(tip,wrist)/dist(pip,wrist)` 的绝对比值（`fist < 1.22`、`open > 1.62`），阈值是用**合成 landmarks** 调出来的；真实 MediaPipe 的比值普遍落在 1.4~1.6 的中间带，四个手势会一起落空。改成掌宽归一化后，真实伸展指 `tipPalm ≈ 1.3~1.6`、收拢指 `≈ 0.45~0.65`，与阈值有充足余量。

**比心 = 拇指与食指「交错」**（026 按用户照片重做）：上方两根手指交叉成 X、**指尖是分开的**，中/无名/小指收拢在掌内。不是 OK 圈，也不是「其余三指翘起」。

> **根因（真机一直识别不出来）**：旧判据 `pinchDist = dist(4,8)/palmWidth < 0.55` 假设「相扣 = 两指尖贴近」，但交错姿态下拇指尖与食指尖分别伸向 X 的两端，实测合成 `pinchDist 1.429`、照片估读约 0.9~1.0 掌宽，远超 0.55 —— 真手势被自己的距离判据挡掉。用户明确「重点在大拇指与食指交错」，所以主判据改成看**指节线段是否相交**，而不是指尖距离。

**主判据（交错，三条同时成立）**：

1. `thumbIndexCross`：拇指指节段 `[[4,3],[4,2],[3,2]]` 与食指指节段 `[[8,7],[8,6],[8,5],[7,5]]` 任一配对在 2D 投影上**严格内部相交**（`segIntersect` 参数法，排除端点搭接/共线）。用多段组合而不是单条线，是为了容忍骨架估读偏差与手指弯曲角度；
2. `crossFront > 0.25`：交点沿 `palmForward`（`wrist(0) → middle_mcp(9)`）的前伸量 **/ 掌宽**。手指伸出去才交得起来；握拳也会检出指节叠压（`cross=true`），但交点贴在掌心（回归 `crossFront -0.032`），过不了这一条；
3. `crossTipGap = pinchDist > 0.45`：交错时两指尖必然分开，以此区别于贴在一起的 OK 圈 / 握拳搭指。

**替代理由**：两指紧贴、投影上看不出交叉时，仍走旧的 `pinchOK = pinchClose && frontAhead && (indexLead || othersFolded >= 2 || front > 0.12)`，保证老用例（`heart` / `heart-loose`）不回退。最后 `&& !vSign`，V 字不与比心混淆。`crossAlt`（食指×中指指节交错）只作**诊断输出**不参与判定 —— 那正是 V 字的几何形状，抢过来会让星云手势失效。

> **更早的两个坑**：① 最初把比心理解成「拇食指相触 + 其余三指翘起」，还用「其余三指至少 2 指伸展」防握拳误判，与 🫰 几何正好相反；② 纠正形状后又把 `pinchDist` 卡在 0.35、且把食指领先/其余三指收拢设成全部必过，真机仍落空。现在握拳靠 `crossFront` 与 `front` 下限挡，不依赖「其余三指伸展」。`?debug=1` 面板逐帧显示 `heart CROSS Y/N ok Y/N xFront xGap alt` 与旧路径的 `close / ahead / lead / fold`，真机一眼能看出是哪条没过。

**星云手势 = V 字 / 剪刀手**（设计选择）：与握拳（四指全收）、露掌心（四指全伸）、比心（拇食指相触）几何互斥，单手静态可辨识、不需要记时序。判据：

- 食指 + 中指伸展（`extendedMask[0] && [1]`）；
- 无名指 + 小指收拢（`foldedMask[2] && [3]`）；
- 食中指尖确实张开 `dist(8,12) / palmWidth > 0.50`（排除「两指并拢」）；
- 拇指没去碰食指 `dist(4,8)/palmWidth > 0.40`（排除与比心混淆）。

握拳 = 0 指伸展且 `avgTip < 0.90`；露掌心 = ≥3 指伸展且 `avgTip > 1.05`。V 字的 `extended = 2` 天然落在两者空档。优先级 `比心 > V 字 > 握拳 > 露掌心`：只用于兜底边界态（例如比心松开的瞬间同时碰到 V 字判据）。

**状态机**：四个独立手势一一对应四形态（`fist→tree / open→burst / v→nebula / heart→heart`），同一手势连续 **3 帧**才触发 + 触发后 **450ms 冷却**。不使用时序组合技，切换形态不依赖前序手势。
> 原 6 帧 + 1.1s 冷却是为合成 landmarks 的稳定帧率定的：真机推理帧率被摄像头 / wasm 拖低后，6 帧可能要 0.5s 以上，而 1.1s 冷却直接把连续变手势的第二次切换压到「极大延迟」。现在 3 帧仍足以滤掉单帧抖动，450ms 只防同一手势反复重触发（不会重复切到已在的形态）；配合 25ms 帧泵与加硬弹簧，端到端触发 4~12ms。

**连续量 / 029 左右位置 → 单向倍率**：预览画面做了 `scaleX(-1)` CSS 镜像而 landmarks 没有，`palmX` 取 `1 - palm.x/aspect` 同步镜像（已修「左右移旋转方向反」）。手掌中心 `palmX - 0.5` 经 **One Euro 滤波**（`minCutoff 1.1 / beta 0.012 / dCutoff 1.0`）+ **死区 0.035** + `rotationGain 3.2` 得到 `swing[-1,1]`（左负右正，画面边缘约 ±1），`scene._loop` 再做 `smooth 0.18s` 指数阻尼。

029 起**左右不再控制方向**，只调快慢：`rateOf(s,min,max) = 1 + (s >= 0 ? max-1 : 1-min)·s`，即居中 1 倍、右半线性到 max、左半线性到 min（`config.SWING`）：

| 形态 | 配置 | 映射 / 实测 |
| :--- | :--- | :--- |
| 圣诞树 | `spinBase 0.42 rad/s`，`spinMin 0.8 / spinMax 1.5` | 恒正向自转，角速度 `0.336 / 0.420 / 0.629 rad/s`（左 / 中 / 右）；只作用于 CPU 目标坐标，顶星段跳过 |
| 爆炸 | 不参与 | 029 恢复上一版球面漂浮（shader `uBurst*0.62` 低频 drift），CPU 目标不做绕 Y 刚体旋转 |
| 星云 | `nebulaMin 0.8 / nebulaMax 1.5` 乘 `MOTION.nebulaSpin 0.12`（037 减半） | `0.096 / 0.120 / 0.180 rad/s`（左 / 中 / 右），方向恒逆时针 |
| 爱心 | `heartMin 0.8 / heartMax 2.0 Hz` | `0.804 / 0.987 / 2.006 Hz`（左 / 中 / 右），居中 1s 震动一下 |

心跳用**累积相位** `uHeartPhase`（`phase += heartRate·dt`，shader 里 `fract(uHeartPhase)`），不再用 `fract(uTime * uHeartRate)` —— 直接改频率会让 lub-dub 相位跳变。丢手超过 500ms 后 `setRotationInput(0)` + `resetZoom()` + 状态机复位，四形态回到 1 倍 / 1Hz；reduced-motion 下 `motionScale=0`，自转 / 星云 spin / 心跳相位都不累积。`palmWidth/0.16` 仍映射到 0.72~1.45 缩放。

**兜底**：非安全上下文、离线资源 HEAD 预检失败、权限拒绝 / 无设备 / 被占用 / 约束不满足、Worker init 12s 超时、逐帧识别报错累计 5 次、识别 6s 无响应、残缺 landmarks、WebGL 不可用 —— 全部把明确状态文字写进说明小窗的 `#info-status`（3.5s 自动清空）、释放摄像头 track，并降级为 `1 / 2 / 3 / 4` 或胶囊按钮手动切换。027 起识别运行中不写任何参数文字，`_fail()` 会先切回未运行态再报错，保证兜底提示不被纯净策略吞掉。

> **踩坑（已修）**：`lastResultAt` 初值为 0，而 `performance.now()` 从页面加载起算。页面跑过 6s（无响应阈值）后再开启摄像头，模型 `ready` 的当帧就会被误判「识别长时间无响应」而降级。修法：在 `start()` 与 Worker `ready` 分支把 `lastResultAt` 重置为当前时间，无响应计时从「模型就绪」起算。

---

## 5. 验收

`src/regression.js` 是合成 landmarks 回归（不参与主流程），浏览器里执行：

```js
playwright-cli eval "(async () => (await import('/src/regression.js')).run())()"
```

覆盖六组手型（`open / fist / v / heart / heart-loose / heart-cross`）分类与**四形态一一映射**、握拳拇指搭食指不误判比心、V 字不与露掌心混淆、比心「三选一可替代理由」（`heart-loose` 的 `indexLead=false` 仍判 `heart`）、**交错主判据只命中照片手型**（`crossOnlyHeart`：其余五组 `crossOK=false`，`heart-cross` 的 `crossOK=true` 且 `pinchDist > crossTipGap`）、3 帧确认、450ms 冷却、One Euro + 死区、丢手缩放回中。帧数与冷却断言直接读 `GESTURE.confirmFrames / cooldownMs`，改参数不会让回归说谎。

**摄像头链路实测（025/026 历史口径，027 起状态文案已改为不显示）**（headless 无真实摄像头，用 `canvas.captureStream()` 伪造媒体流）：`getUserMedia → video.play() → createImageBitmap → module Worker detectForVideo → result 回传 → analyze → 无手降级` 全链路跑通，`gesture: running`、预览小窗与 ⓘ 状态文字正确、60fps。再用 `injectLandmarks()` 把合成手型注入真实控制器，端到端验证 `heart→爱心 / heart-loose→爱心 / fist→树 / v→星云 / open→爆炸`，触发耗时 12/5/5/4/6ms，状态文案与冷却同步生效；`confirm` 计数读取 `GESTURE.confirmFrames`（显示 `/3`）。

实测：`npm run build` 通过无警告；dev server 下 0 console error；`drawCalls: 1`、`count: 24000`、四形态全 60fps；**015 专项**：`samplePositions()` 实测星云 3s 内 spin 增量 41.3°、四个盘粒子绕亮核中心的角增量 41.2~41.3°（自转生效），切到爱心后 spin=0 且六个采样粒子极角变化全为 0°（无绕 Z 回旋）；`F` 与「全屏」按钮在受限浏览器下自动降级为沉浸视图。**016 专项**：缩放上限收到 80% 并加居中补偿 + 透视修正后为 tree 0.847 / burst 1 / nebula 0.916 / heart 0.866，最大缩放下实测树主体占屏高 83.7%（10.6%~94.2%）、心形 69.3%（15.2%~84.6%），均不再突破边界；心形改全域均匀填充后中心与外环密度比 ≈1.16（015 的亮环/暗洞结构已消失）。**017 专项**：爱心 `facing` 恒为 0（手势旋转把 `rotation` 拉到 0.498 时仍为 0）；点尺寸跟随缩放后心形区域均值 74.2、`>200` 高亮像素 11902（016 糊版 86.7 / 17176，全幅缩版 60.6 / 8050），颗粒分明又不发暗。**018 专项**：心形改「离散颗粒层」构建后，颗粒可辨、黑间隙与轮廓干净，均值 70.4 / `>200` 高亮 9207（017 噪点版 72.7 / 11407），饱满外形与均匀密度不变；形态权重平滑过渡（无瞬移）；Worker 离线初始化 `ready: GPU`；按钮 / 键盘 / H 沉浸 / 权限拒绝兜底全通过；1440×900 与 520×900 窄屏构图完整；回归 `pass:true`；`?debug=1` 诊断面板逐帧输出判据正常。**019 专项**：撤掉全部心形专属视觉处理后，1440×900 同口径统计四形态「高亮像素 / 亮像素」为 tree 0.0195 / burst 0.0158 / nebula 0.0131 / **heart 0.0161**（落在其余三形态区间内，单点亮度与尺寸配平已统一），颗粒高频能量/亮区均值 heart 0.295（burst 0.337 / nebula 0.203）；心形宽/高实测 ≈1.18（原 0.88），最大缩放 `zoomLimit heart 0.993` 下主体占屏 x 21.2%~79.3%、y 10.9%~87.0%（占高 76.1%，未突破 80%）；`facing` 恒 0、切爱心 `spin` 清零、星云 2s 内 `spin 0.48 rad`（≈27.5°，与 `0.24 rad/s` 吻合）；0 console error、`drawCalls 1`、`count 24000`、回归 `pass:true`、四形态 55~60fps。**020 专项**：`getInfo().fireworks` 实测 1440 粒子 / 8 组，2.6s 内 8 次发射、5 组活跃，`directions` 同时覆盖 10 点与 2 点；`setRotation(1)` 把树转到 `rotation 1.853 rad`（≈106°）时顶星仍是尖朝上的对称正五角星（`uFacing` 补偿生效）；切 burst/nebula/heart 后 `weights.tree → 0`、烟花完全隐藏，心形截图偏色像素 1913 与 019 的 1914 基本一致（无彩色残留）；四形态 `drawCalls 1 / 60fps`、`zoomLimit` tree 0.873 / burst 1 / nebula 0.916 / heart 0.993（后三者与 019 一致）；回归 `pass:true`、0 console error。**021 专项**：`getInfo().fireworks.intervals` 实测单边发射间隔 10 点侧 `[0.93,0.53,1.30,1.13,1.03,1.17,1.07,1.20]`、2 点侧 `[0.57,1.03,1.37,1.50,1.30,0.53,0.93,0.87]`，全部落在 0.5~1.5s 且左右独立；切星云时逐帧 `facing` 恒 0、`rotation` 不再归零（旧版 1.2s 内从 35 rad 掉到 5.8 rad），`samplePositions()` 显示粒子坐标连续渐变收敛、无瞬移；四形态来回切换 `facing` 全 0、`zoomLimit` 与 020 一致、`drawCalls 1`；树转到 182° 时顶星粒子固定不动而枝叶粒子绕 Y 明显旋转（顶星仍尖朝上正五角星）；HUD 与胶囊均显示「圣诞树」；回归 `pass:true`、0 console error。headless 环境本轮 rAF 被系统限到 30fps（树/爆炸形态一致，非代码开销）。**022 专项**：16s 内 11 发，`intervals` = `[2.42,1.65,2.40,1.53,2.13,1.70,1.73,1.83,2.17,2.43]` 全部落在 1.5~2.5s；`sideSequence` = `["2点","10点","2点","10点","2点","10点","2点","10点","2点","10点"]` 严格交替；`active: 1`（同一时刻只有一发，单边放）；四形态 `facing` 全 0、`drawCalls 1`、`zoomLimit` 与 021 一致，回归 `pass:true`、0 console error。**024 专项**：补齐左水平星芒后，放大截图确认左右各一条 4~5 个金点的水平光线、长度与亮度接近；水平带亮像素左右比从 `*未补齐时* 3.06~3.14（连拍 3 帧稳定，非闪烁波动）` 降到 `1.6~1.8`（阈值 140/190）；四形态 `facing` 全 0、`drawCalls 1`、60fps、`zoomLimit` 与 023 一致；回归 `pass:true`、0 console error。**023 专项**：爆开半径 `1.3~3.2 → 1.95~4.8`（×1.5）、火花点 `aSize 0.055~0.27 → 0.0825~0.405`（×1.5，避免团放大后密度塌）；抓 burst 瞬间截图，上半屏彩色点云 bbox 宽 367px、最高到 y=3 仍在上边界内，粒子更大更分明；节奏仍 1.5~2.5s 严格交替、`active 1`；四形态 `facing` 全 0、`drawCalls 1`、`zoomLimit` 与 022 一致；回归 `pass:true`、0 console error。

> 摄像头权限请在**系统浏览器**（Chrome / Edge / Safari）打开 `http://127.0.0.1:5174/` 并允许；WorkBuddy 内置预览面板的 webview 可能不给摄像头权限，此时说明小窗的状态行会显示权限拒绝提示（3.5s 后自动清空），四个手势自然都用不了。027 起胶囊面板恢复，历史专项中提到的「按钮 / 胶囊」不再是 025 之前的遗留说法。**手势识别时默认不显示任何参数**，需要看诊断数值时在 console 调 `window.particleTree.setDiag(true)`，用它区分「没有 landmarks（权限/无手）」和「有 landmarks 但判据不达标」。
>
> **真机复测（拇指食指交错）**：打开 `http://127.0.0.1:5174/`，开手势后在 console 调 `window.particleTree.setDiag(true)`（027 起 `?debug=1` 会在开手势时被自动压制），做照片里的交叉手势，看 `heart CROSS` 与 `ok` 是否都为 `Y`；`CROSS` = 指节线段检出交错，`ok` 还要求 `xFront > 0.25` 且 `xGap > 0.45`。若 `CROSS N`，说明这个角度投影上没交叉（可把 `tipPalm / pinch / xFront / xGap` 记下来微调 `GESTURE.crossFront / crossTipGap`）；若 `CROSS Y` 但 `ok N`，看是 `xFront`（交点太靠掌心，像握拳）还是 `xGap`（两指尖太近）。`alt Y` 仅表示食中指也交叉，不参与判定。紧贴式比心仍看旧路径的 `close / ahead / lead / fold`。headless 环境没有真实摄像头，这一步必须在系统浏览器完成。

**025 专项（UI 极简）**：DOM 里 `#legacy / #hud / #dock / .shape / [title]` 全部为 0，画面上唯一可见 UI 是 `#info-wrap` 的 22px 圆圈 ⓘ（左下 20px/20px）；`#info-panel` 默认 `visibility:hidden / opacity:0 / pointer-events:none`，hover 与 `:focus-within` 后 `visibility:visible / opacity:1 / transform:none`，说明含四手势映射 + 旋转缩放 + `1/2/3/4、C、F、H、D` 快捷键；状态文字只写 `#info-status`，切形态 / 开关手势 / 权限拒绝都不在画面上留文字；`H` 的 `body.clean .ui` 连 ⓘ 一起隐藏；`C / F / H / D / 1~4` 快捷键、`window.particleTree` 调试句柄、四形态 `drawCalls 1 / count 24000`、回归 `pass:true`、0 console error 全部保持。

**026 专项（拇指食指交错 → 爱心）**：按用户照片把主判据从「两指尖贴近」换成「指节线段交错」。合成回归 `pass:true` / `crossOnlyHeart:true`，六组手型关键数值：`heart-cross` = `cross Y / crossOK Y / xFront 0.964 / xGap 1.429 / pinchOK N / gesture heart`（证明旧判据会挡掉、新判据接住）；`fist` = `cross Y` 但 `xFront -0.032 / xGap 0.061` → `crossOK N / gesture fist`（叠压不误判）；`heart` 与 `heart-loose` 仍走 `pinchOK Y`（老用例不回退）；`v` / `open` 无交叉。端到端 `injectLandmarks()` 六组手型按 3 帧确认 + 450ms 冷却依次注入，`fist→tree / v→nebula / open→burst / heart-cross→heart / heart-loose→heart / heart→heart` 全部命中；`?debug=1` 面板对照片手型输出 `gesture heart ... heart CROSS Y ok Y xFront 0.96(>0.25) xGap 1.43(>0.45) alt Y ... close N ahead Y lead Y fold 3/3`；`drawCalls 1 / count 24000`、0 console error。

**027 专项（历史，说明常驻 / 胶囊 / 纯净识别；显隐规则已由 031 重写）**：初始 `body.info-open`，`#info-panel opacity 1 / visible / pointer-events auto`、`#dock visible`、7 个按钮（圣诞树 active / 爆炸 / 星云 / 爱心 / 全屏 / 开启手势 + 分隔符）；按 `I` 后 `info-open` 消失，说明与胶囊 `hidden`、只剩 22px ⓘ；收起态 hover 展开 `visible`，2.6s 后 `body.hover-off` 自动收起为 `hidden`，移开再悬停重新展开，再按 `I` 恢复常驻。胶囊按钮点 `heart`/`nebula` 分别切形态且 active 唯一；「全屏」在受限浏览器降级为 `body.clean` 沉浸视图并给出一次性提示；「开启手势」→ 按钮变「关闭手势」+ `.on`、`gesture: running`、预览显示。纯净链路：用 `canvas.captureStream()` 伪造媒体流真实开启识别后，`#diag.hidden=true`、`#diag.textContent=''`、`#info-status=''`，按 `D` 也打不开诊断；即使 `?debug=1` 初始 `diag=false`，开手势后强制 `setDiag(false)`；console `setDiag(true)` 可强制显示并在注入照片手型后输出 `heart CROSS Y ok Y xFront 0.96 ...`，`setDiag(false)` 收起。`H` 用 `body.clean .ui *` 的 `!important` 覆盖 `info-open` 特异性，实测 ⓘ / 说明 / 胶囊全 `hidden` 且可恢复；520×900 窄屏胶囊移到顶部 (130,14,260×80)，与说明面板 (14,581,268×271) 不重叠。回归 `pass:true / crossOnlyHeart:true`、`drawCalls 1 / count 24000 / 60fps`、0 console error。

**028 专项（历史，方向控制已被 029 全部取消）**：`setSwing(±1/0)` 经 0.18s 阻尼后 `swing ≈ ±0.98 / 0`，`rates` 为 `spin 1.49/1.48/1.01`、`nebula 1.49/0.52/0.99`、`heart 1.99/1.02/1.49`（右/左/中）。树形态实测角速度 `+0.629 / -0.627 / +0.421 rad/s`（基准 0.42、上限 0.63 = 1.5 倍）；爆炸形态 `dRot +0.756 / -0.629` 时三个不同粒子的绕 Y 极角变化 `-0.756 / +0.628`（整团刚性旋转、方向相反）；星云 `spin` 增量 `0.360 / 0.121 / 0.240 rad/s`（0.24 × 1.5/0.5/1.0，方向恒逆时针）；心跳相位 `2.005 / 1.003 / 1.502 Hz`（1~2 区间）。真实 landmarks 链路：把合成手型整体左右平移 ±0.18 注入 14 帧，`swing +0.468 / -0.566 / -0.077`，倍率随之落在树 1.23~1.28、星云 0.72~1.23、心跳 1.22~1.73。方向死区 0.12 修掉「从 -1 回中心时阻尼残留 -0.02 仍判左转」：现在中心 `dRot +0.421` 恒正向。回归 `pass:true / crossOnlyHeart:true`、四形态 `drawCalls 1 / count 24000 / 60fps`、`facing 0`、`infoOpen true / diag false`、0 console error。

**029 专项（单向倍率）**：`setSwing(1/-1/0)` 阻尼后 `swing = 1/-1/0`，`rates` 精确为 `{spin 1.5, nebula 1.5, heart 2.0}` / `{0.8, 0.8, 0.8}` / `{1, 1, 1}`；树 `rotation` 三档全为**正向** `+0.629 / +0.336 / +0.420 rad/s`（0.42 × 1.5/0.8/1.0），不再有左转；爆炸在 `dRot +0.757`（全局 rotation 仍在累积）时三个粒子绕 Y 极角变化与坐标位移**全为 0**，`weights.burst ≈ 1` 说明 shader 漂浮仍在，即恢复上一版运动形式；星云 `spin` 增量 `0.355 / 0.190 / 0.242 rad/s`（0.24 × 1.5/0.8/1.0，恒逆时针）；心跳相位 `2.006 / 0.804 / 0.987 Hz`，居中正好 1s 一下。回归 `pass:true / crossOnlyHeart:true`、`drawCalls 1 / count 24000 / 60fps`、`infoOpen true / diag false`、0 console error。

**030 专项（历史，已被 031 的点击常驻 / 初始只留胶囊取代）**：初始 `body.info-open`，`#info-pill` 为 `inline-flex` 胶囊 (20,670,81,30)、`#info-dot` `display:none`；`#info-panel` 默认 `opacity 0 / visibility hidden / pointer-events none`，位置 (20,391,268,271) 正好在胶囊上方 12px；`#dock` visible (442,656,397,44)、6 个按钮；`#legacy / #hud / [title]` 全为 0。悬停胶囊 400ms 后说明 `opacity 1 / visible / pointer-events auto / transform none`，**持续悬停 3.2s 仍 visible 且无 `hover-off`**（`mouseenter` 在 `infoOpen` 时直接 return，胶囊态不自动收起）；移开即收起。按 `I` → `infoOpen:false`、胶囊 `display:none`、ⓘ `grid` (20,678,22,22)、说明与胶囊面板 `visibility:hidden`；收起态 hover 0.4s 展开、3s 后 `body.hover-off` + 说明 hidden，移开再悬停重新展开（无 `hover-off`），再按 `I` 恢复胶囊与 dock。窄屏 520×900：胶囊 (14,856,81,30)、说明 (14,573,268,271)、dock (130,14,260,80) 互不重叠；`H` 沉浸过渡结束后 pill / dock / panel / wrap 全 `hidden`。回归 `pass:true / crossOnlyHeart:true`、`drawCalls 1 / count 24000 / 60fps / facing 0 / infoOpen true / diag false`、0 console error。`npm run build` 产物 `index-BXYFJtcZ.js` / `index-H_uxAC7K.css`。

**031 专项（历史，显隐规则已由 033 改为非全屏恒常驻）**：初始 `body.classList=[]`、`aria-expanded=false`、`#info-pill` `inline-flex` (20,670,81,30)、`#info-panel` 与 `#dock` 都 `opacity 0 / hidden`、`#info-dot` 数量为 0。悬停胶囊 → `body.info-show`、说明 `opacity 1 / visible / pointer auto`、控制胶囊同显、**持续 3.2s 仍 visible**（无 `hover-off`）；移开 0.7s 后两者 hidden、class 清空。点击 → `info-show + info-pinned`、两者 visible，移开鼠标仍 visible；再点击 → 两者 hidden、class 清空、`aria-expanded=false`（鼠标仍在胶囊上也不会被 hover 抢回展开）；移开再悬停又能展开。`I` 键与点击等价（两次按分别得到 `info-show+info-pinned` / 空 class）。从胶囊移到底部控制胶囊点 `heart` 按钮成功切换 `shape:heart`、`active ['heart']` 且 dock 未被收起（180ms 宽限生效）。说明 keys 三行文本为「点击 / I 常驻开关」「1 / 2 / 3 / 4 切换形态」「C 手势识别 F 全屏 H 隐藏界面」，C/F/H 同一行。窄屏 520×900 胶囊 (14,856,81,30) / 说明 (14,573,268,271) / dock (130,14,260,80) 互不重叠；`H` 后 pill / panel / dock 全 hidden 且可恢复。回归 `pass:true / crossOnlyHeart:true`、`drawCalls 1 / count 24000 / 60fps / facing 0 / diag false`、0 console error。`npm run build` 产物 `index-ChZxE2xj.js` / `index-xB_2tFQ9.css`。

**032 专项（柔化星云边缘 + 加密背景星场）**：根因是盘半径 `rr = 2.2 + pow(rng,0.9)*12.5` 在 14.7 **硬截断**，且径向近似均匀、边缘密度不降，投影后勾出一圈清晰椭圆；背景星点名义 12% 但末 6% 是烟花段（星云下 `vis=0`），真正可见只有 1440 颗。改法见构造表：主体盘 + 20% 指数长尾外晕 + 多频角度起伏 + `tone` 径向淡出；背景段提前到 `q>=0.74`，可见星点 4800 颗（×3.33）。`buildNebula()` 返回 `edge` 掩码供 `computeBounds()` 排除外晕，避免外缘把主体包围盒拉大导致星云被缩小（实测 `zoomLimit nebula 0.946`，031 为 0.916，主体略放大未破 80%）。径向密度分带（每 2 世界单位）实测 `[22,1302,1643,1837,2624,2974,1762,653,271,96,12,4,0,0,0]`，从峰值后连续衰减、无某一带突然归零 → 无硬边；截图确认亮核 / 旋臂 / 伴星系保留、外缘雾状消散、星场明显变密。四形态 `zoomLimit` tree 0.873 / burst 1 / nebula 0.946 / heart 0.993、`drawCalls 1 / count 24000 / 60fps / facing 0`、031 UI 初始态不变；回归 `pass:true / crossOnlyHeart:true`、0 console error。`npm run build` 产物 `index-CG_arkGQ.js`。

**033 专项（历史，左下胶囊已由 035 删除；显隐机制沿用）**：初始 `body.info-show`、`clean false`，胶囊 (20,850,81,30) / 说明 (20,546,268,292) / dock (522,836,397,44) 全 `visible`，`#info-pill` 的 `role` 为 `null`（不再是按钮）；keys 四行文本为「非全屏胶囊常驻；全屏后按 H 隐藏」「退出全屏自动恢复胶囊常驻」「1 / 2 / 3 / 4 切换形态」「C 手势识别 F 全屏 H 隐藏胶囊」。非全屏依次做「移开鼠标 + 按 `I` + 按 `H` + 点击胶囊」后 class 仍只有 `info-show`、三块全 visible、`clean false`（切换显隐已取消）。headless 里 `F` 因 `not granted` 降级为沉浸视图（`immersiveFallback true / clean true`），此时按 `H` → 三块 visible（无 clean）、再按 `H` → 三块 hidden、按 `F` 退出 → `clean false` 且三块恢复 visible。另用只读伪造 `document.fullscreenElement` + 派发 `fullscreenchange` 覆盖真实全屏分支：进入全屏胶囊仍显示 → 按 `H` 全 hidden → 退出全屏 `fullscreenchange` 清 `clean`，过渡 0.6s 后三块 `visible / opacity 1`。控制胶囊点 `heart` 成功（`shape:heart`、active 唯一）；窄屏 520×900 胶囊 (14,856,81,30) / 说明 (14,552,268,292) / dock (130,14,260,80) 不重叠；回归 `pass:true / crossOnlyHeart:true`、`drawCalls 1 / count 24000 / 60fps`、0 console error。`npm run build` 产物 `index-CuzRkcc5.js` / `index-BboFxXeE.css`。

**034 专项（历史，闪烁节奏已由 036 改为 1~1.5s 段交替）**：`starMask = step(2.5, aNebulaRole)` 统一收口三处（drift / 星色 / 点尺寸），并新增 `sFreq = 1.8 + 6.0*fract(aSeed*7.31)`、`sWave = (0.5+0.5*sin(uTime*sFreq+ph))*(0.86+0.14*sin(uTime*sFreq*1.73+ph*2.3))`、`twinkle = mix(1.0, 0.12+1.30*pow(sWave,2.2), starMask*uNebula)` 乘进 `vAlpha`；只走亮度通道，位置与清晰度配平不变。**位置不动量化**：切星云稳定后取 5 个背景星点 `[18000,19000,20000,21000,22000]` 采样，2.5s 后 `maxDelta = 0`（五个粒子 xyz 全无变化），同时 CPU 侧星云自转只作用 `role<2.5` 的目标坐标。**忽明忽暗量化**：连拍 6 帧（间隔 0.35s），在右上 400×250 纯星场区固定 10 个亮点坐标逐帧读灰度，单颗亮度如 `199→62→84→176→71→74`、`150→75→52→50→92→146`，区域亮像素数 `941→1067→1249→1356→1377→1255`（有涨有落、非单调），位置坐标不变。截图确认星点明暗层次分明、星系盘与伴星系保留、UI 常驻。四形态 `zoomLimit` tree 0.873 / burst 1 / nebula 0.946 / heart 0.993、`drawCalls 1 / count 24000 / 60fps / facing 0`、回归 `pass:true / crossOnlyHeart:true`、0 console error。`npm run build` 产物 `index-DmBQePFJ.js`。

**035 专项（去掉「使用说明」胶囊，只留说明框）**：`#info-pill` 节点与 CSS 规则全删，页面里 `#info-pill` 数量为 0；`#info-panel` 改 `position:static` 后与 `#info-wrap` 同框 (20,588,268,292)，底部距视口 20px，`dock` (522,836,397,44) 与说明框 x 区间不重叠；keys 四行文本为「非全屏说明框与控制胶囊常驻」「全屏后按 H 隐藏，退出全屏自动恢复」「1 / 2 / 3 / 4 切换形态」「C 手势识别 F 全屏 H 隐藏界面」，标题仍是「使用说明」。非全屏按 `H`/`I` 后 class 仍只有 `info-show`、说明框 visible；`F` 降级沉浸视图 → `clean true` 说明框与 dock 全 hidden → `F` 退出 → `clean false` 全部恢复 visible。窄屏 520×900 说明框 (14,594,268,292) 与 dock (130,14,260,80) 不重叠；控制胶囊点 `nebula` 成功（`shape:nebula`）；回归 `pass:true / crossOnlyHeart:true`、`drawCalls 1 / count 24000 / 60fps`、0 console error。`npm run build` 产物 `index-COwuXGie.js` / `index-DNdZEEBX.css`。

**036 专项（慢闪 + 明暗强制交替）**：撤掉 034 的 `sFreq/sWave` 二次谐波快闪，改为确定性段序列 `B(n)=n·1.25+starJit(n,aSeed)`，`starHash = fract(sin(n·12.9898 + aSeed·78.233)·43758.5453)`、`starJit=(starHash-0.5)·0.25`；`st = uTime + aSeed·43` 错开各星相位，段归属用 `n0=floor(st/1.25)` 与前后边界比较做 ±1 段修正，段内 `smoothstep` 过渡，**无需新增逐帧 attribute**。用 JS 复现同一公式对 24 颗真实 `aSeed` 量化：`24×24` 段长 `min 1.0125 / max 1.4975`（严格落在 1.0~1.5s），14s 内共 275 次 0.5 穿越、相邻穿越间隔 `1.14~1.38s`、`allAlternating:true`（方向逐次相反）、`maxStillSeconds 0.02`（无恒定亮/暗停留）；完整明暗周期 `2~3s`，比 034 的 `0.8~3.5s` 随机快闪明显更慢。渲染侧：连拍 6 帧固定 8 个星点坐标亮度序列仍有涨有落（如 `92→156→127→54→130→154`），`samplePositions` 五颗背景星 2.5s `maxDelta=0`（位置不动不变）；截图确认星场密、明暗层次自然、星系盘与伴星系保留。四形态 `zoomLimit` 与 035 一致、`drawCalls 1 / count 24000 / 60fps / facing 0`、035 常驻 UI 不变、回归 `pass:true / crossOnlyHeart:true`、0 console error。`npm run build` 产物 `index-DnUSfxFD.js`。

**037 专项（星云自转速度减半）**：`config.MOTION.nebulaSpin 0.24 → 0.12 rad/s`（约 26s 一圈 → 约 52s 一圈），`particles.js` 的 `spin += dt·nebulaSpin·motionScale·nebulaRate` 不用改，029 的 `rateOf(swing,0.8,1.5)` 倍率、圆盘本地坐标自转链路、背景星点不参与旋转都保持不变。用页面内 `performance.now()` 与 `getInfo().spin` 精确量化（避免 shell 计时误差）：`setSwing(0/1/-1)` 三档 `dt 3.61/3.61/3.62s`，实测 `0.1198 / 0.1800 / 0.0958 rad/s`，正好是 036 基准 `0.242 / 0.355 / 0.190` 的一半；`rates.nebula` 仍 `1 / 1.5 / 0.8`，方向恒逆时针。五颗背景星 3s `maxDelta=0`（自转下放 CPU 目标、只作用 `role<2.5`，恒星仍原地不动）；四形态 `zoomLimit` 与 036 一致、`drawCalls 1 / count 24000 / 60fps / facing 0`、035 常驻 UI 不变、回归 `pass:true / crossOnlyHeart:true`、0 console error。028/029 历史专项里记的星云 spin 数字是旧基准 0.24，不再适用。`npm run build` 产物 `index-DFFUJwJ7.js`。

**038 专项（说明框标题旁注明全屏隐藏规则）**：小陈「使用说明的悬浮框里，标题使用说明旁边就括号注明（全屏模式下按 H 隐藏）」。只改两处：`index.html` 把 `<div class="title">使用说明</div>` 改成 `使用说明<span class="note">（全屏模式下按 H 隐藏）</span>`；`style.css` 新增 `#info-panel .title .note { margin-left: 4px; color: rgba(255,220,170,.48); font-size: 10px; letter-spacing: 0; }`（主标题是 `var(--gold)` + `.1em` 字距，注明弱化不抢眼）。`main.js`、keys 四行文案、说明框定位与显隐状态机全部不动。本地 Playwright 验收：标题文本 `使用说明（全屏模式下按 H 隐藏）`，`.note` 计算样式 `10px / rgba(255,220,170,0.48) / letterSpacing normal`，说明框仍 (20,588,268,292)、`#info-panel` 与 `#dock` 都 visible、`body.info-show`、`drawCalls 1 / count 24000`，0 console error。`npm run build` 产物 `index-vxtFEJXY.js` / `index-BYbPYe2g.css`。

调试句柄：`window.particleTree.getInfo()` 返回形态、权重、drawCalls、Bloom、FPS、缩放、旋转、手势状态、`fullscreen` / `infoShow`（033 非全屏恒 true）/ `clean` / `immersiveFallback`、`diag`，以及 029 的 `swing / rates{spin,nebula,heart} / heartPhase / spin`；`setDiag(on)` 可强制诊断，`setClean(on)` 只在全屏 / 沉浸态下切 `body.clean`（031 的 `setInfoOpen` 已移除），`setSwing(v)` 直接注入 `swing[-1,1]` 便于量化速率；`setShape() / setZoom() / setRotation() / startGesture() / stopGesture() / injectLandmarks(lms, aspect)` 可直接调（配合 `regression.js` 导出的 `hand(kind)` 做真机阈值调试；合成手型传 `aspect = 1`，真实 landmarks 省略则用视频长宽比）。

---

## 6. 目录结构

```
particle-christmas-tree/
├── index.html                 # 纯黑画布 + 左下常驻使用说明框（038 标题旁注明全屏按 H 隐藏）+ 底部控制胶囊 + 诊断 + 预览
├── vite.config.js             # 127.0.0.1:5174、three 拆包、public 离线资源不打包
├── package.json               # three 0.187.0 / @mediapipe/tasks-vision 1.2.3 / vite 6
├── public/
│   ├── hand-worker.js         # MediaPipe module Worker（ModuleFactory 兼容 / GPU→CPU / close）
│   ├── mediapipe/             # vision_bundle.mjs + wasm/ 本地离线运行库
│   └── models/                # hand_landmarker.task
└── src/
    ├── main.js                # 编排、快捷键、info-show 恒常驻 / 全屏 H 隐藏 / 退出恢复、console API
    ├── style.css              # 纯黑、info-show 常驻说明框与控制胶囊、body.clean 全隐藏、窄屏
    ├── config.js              # 全部可调参数（粒子/弹簧/alpha/Bloom/手势/One Euro/烟花/SWING 挥动速率）
    ├── shapes.js              # 四形态预计算 + 角色/颜色/空间亮度场/正五角星顶星/烟花配色/星云长尾外晕
    ├── particles.js           # BufferGeometry + Points + ShaderMaterial + 弹簧积分 + 烟花状态机 + 恒星原地闪烁
    ├── scene.js               # renderer / camera / Bloom / 自转与旋转缩放 / 渲染循环
    ├── gesture-state.js       # analyze()（掌宽归一化 / 指节线段交错检测）+ GestureStateMachine
    ├── gestures.js            # 摄像头、离线预检、帧泵、连续量、兜底、骨架
    ├── one-euro.js            # One Euro 滤波 + 死区
    └── regression.js          # 合成 landmarks 回归 + hand() 手型构造（不参与主流程）
```

第三方许可：Three.js（MIT）、MediaPipe tasks-vision / HandLandmarker（Apache-2.0）。离线副本仅用于本地运行，未改动源码。
