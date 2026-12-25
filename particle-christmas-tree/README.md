# 粒子圣诞树 · 手势交互

纯前端 Vite + Three.js + MediaPipe Tasks Vision。**24000 粒子**在单个 `BufferGeometry` + `Points` + `ShaderMaterial`（`AdditiveBlending`）里预计算四形态目标坐标，用弹簧积分过渡；纯黑背景四角干净，暖金橙金锥体树、螺旋灯带、红蓝白装饰球、金色五角星与星芒，星云与爱心形态，UnrealBloomPass 辉光但核心保持金色不洗白。摄像头手势识别全部离线运行，不访问任何 CDN。

---

## 1. 直接运行

**线上地址**：https://chenzy1999.github.io/ （GitHub Pages，HTTPS，手机可直接打开并使用摄像头）。

```bash
cd particle-christmas-tree
npm ci
npm run dev          # http://127.0.0.1:5174/
```

其他命令：

```bash
npm run build        # 产出 dist/（含全部离线 wasm 与模型）
npm run preview      # 预览 dist/，同样在 127.0.0.1:5174
```

> 摄像头必须走 `http://127.0.0.1` 或 `https`（浏览器安全上下文），`file://` 会被拦；`vite.config.js` 已固定 `host: 127.0.0.1`。
> `dist/` 的 wasm / 模型使用 `/mediapipe/...`、`/models/...` 绝对路径，部署时请从**站点根路径**提供静态文件。

**离线资源**：`public/mediapipe/wasm/`（tasks-vision 1.2.3 运行库，约 30 MB）+ `public/models/hand_landmarker.task`（7.8 MB）+ `public/mediapipe/vision_bundle.mjs` 全部为本地副本。`@mediapipe/tasks-vision@1.2.3` 在 `package.json` 中锁定版本，运行时从本地副本加载，装好依赖后断网可跑。

---

## 2. 交互

| 动作 | 效果 |
| :--- | :--- |
| **握拳** | → 圣诞树 |
| **露出掌心**（五指张开） | → 爆炸 |
| **V 字 / 剪刀手**（食指中指伸展张开、其余收拢） | → 星云 |
| **拇指与食指交错比心**（上方两根交叉成 X、指尖分开，中/无名/小指收拢） | → 爱心 |
| 手掌左右位置 | 只调快慢、不控方向：圣诞树 / 星云居中 1 倍速、最右 1.5 倍、最左 0.8 倍；爱心居中 1s 震动一下、最右 2Hz、最左 0.8Hz；爆炸不旋转，保持球面漂浮。One Euro 滤波 + 死区 + 0.18s 阻尼 |
| 手靠近 / 远离 | 缩放（掌宽估计距离）；上限按当前形态主体包围盒动态计算，长宽各不超过屏幕 80%，缩放时主体自动居中 |
| 手离开画面 | 缩放恢复默认、旋转归零 |
| `1 / 2 / 3 / 4` / 胶囊四形态按钮 | 手动切换圣诞树 / 爆炸 / 星云 / 爱心（当前形态按钮高亮） |
| `F` / 胶囊「全屏」 | 浏览器全屏显示（进入时缩放回适配视图）；权限被拒时降级为纯画布沉浸视图 |
| `C` / 胶囊「开启手势」「关闭手势」 | 开关摄像头手势，按钮文案随状态同步 |
| `H` | 仅全屏 / 沉浸视图下有效：隐藏 / 恢复说明框、控制胶囊、诊断、预览 |
| 退出全屏 | 自动清掉 `body.clean`，说明框与控制胶囊恢复常驻显示 |
| `D` / `?debug=1` | 手势判据诊断面板，仅在手势未开启时可用；真机调阈值可在未开启手势时用 console `window.particleTree.setDiag(true)` 强制打开 |

---

## 3. 界面

- 左下角常驻**使用说明框**，标题旁注明「（全屏模式下按 H 隐藏）」；底部**控制胶囊**含四形态按钮、全屏、开关手势。两者在 `body.info-show` 下常驻显示。
- 全屏 / 沉浸视图下按 `H` 走 `toggleHideUI()` 切 `body.clean`，其 `.ui, .ui *` 的 `!important` 规则一次隐藏说明框、控制胶囊、诊断与预览；再按 `H` 恢复。`fullscreenchange` 退出时会 `restoreUI()` 自动恢复常驻。
- 说明框内容：四手势映射、旋转缩放、`1 / 2 / 3 / 4` 切换形态、`C 手势识别 / F 全屏 / H 隐藏界面`，以及非全屏常驻、全屏隐藏、退出恢复的规则。
- 手势识别运行时画面纯净：`setStatus()` 不写任何文字，`onRunningChange(true)` 强制收起诊断面板并清空状态行，`D` 键与 console 强制调试入口都不再能把它拉回来；非运行态的一次性提示 3.5s 后自动清空。
- 窄屏（≤640px）控制胶囊移到顶部居中两行，避免压住左下说明框。

---

## 4. 移动端（iOS Safari）

手机直接打开 **HTTPS 线上地址**即可（摄像头属于安全上下文 API，`http://` 局域网地址不可用）。点底部胶囊「开启手势」并在弹窗中允许摄像头，前置摄像头预览出现在右上角，把手放进画面即可用四手势切换形态。

- **播放与权限**：`<video>` 带 `autoplay / playsinline / webkit-playsinline / muted`；`getUserMedia` 是点击回调后的第一个异步调用，离线资源预检在页面加载时异步完成并缓存结果，不占用用户激活链；`srcObject` 赋值后立即 `play()`。
- **约束降级**：iOS 上依次尝试 `facingMode: 'user'` + `width/height max 1280×720` → 仅 `facingMode` → `video: true`；权限 / 设备类错误不重试，避免二次弹窗被拒。切后台会暂停视频流，回前台自动重新 `play()` 并重置无响应计时。
- **识别链路**：iOS Safari 在主线程以 CPU delegate 加载 MediaPipe，直接把 `<video>` 交给 `detectForVideo`，不依赖 Worker 里的 OffscreenCanvas / WebGL2 / ImageBitmap；其他平台识别跑在 module Worker 中（GPU→CPU 降级），不阻塞渲染线程。桌面 `createImageBitmap(video)` 不可用时降级为 canvas 读像素送 Worker 的 `ImageData` 通道。两条路径都回传真实帧宽高比，竖屏摄像头流下 x/y 尺度校正同样准确。
- **模型预加载**：页面加载约 2.5 秒后在空闲回调里把 wasm 与模型备好（不申请摄像头，省流量模式 / 2G 不预载），点「开启手势」即可秒开；关闭手势只释放摄像头，模型留在内存。模型初始化 30s、无响应 10s，首帧另给 3 倍预热时间。
- **真机灵敏度**：检测 / 存在 / 跟踪置信度均 0.4，同手势连续 2 帧触发、380ms 冷却、允许夹 2 帧未识别；握拳与张掌按平均指尖距放宽，握拳另要求手腕在中指根下方。
- **节奏与画质**：推理帧间隔上限 66ms；触屏设备渲染像素比上限 1.5，面板去掉毛玻璃。
- **触控界面**：胶囊按钮最小 44×44，布局避开刘海与底部安全区（`env(safe-area-inset-*`）；右下角 ⓘ 小圆点用于隐藏 / 恢复全部界面，隐藏态下自身仍可见，再点一次恢复常驻。

> 手机没有键盘，四形态、全屏、开启手势、隐藏界面都有对应按钮；`1/2/3/4`、`C`、`F`、`H` 快捷键与桌面端一致。

---

## 5. 粒子系统（`src/particles.js` + `src/shapes.js`）

**一次 draw call**：`COUNT = 24000`，单个 `THREE.Points`，`position` 用 `DynamicDrawUsage` 每帧上传；静态 attribute 为 `aColor / aSize / aSeed / aKind / aGlow / aNebulaRole / aNebulaTone`，四形态共用一套尺寸与亮度配平，无形态专属的颗粒/亮度 attribute；唯一逐帧上传的额外 attribute 是烟花淡出 `aFireworkFade`。

角色分段（`aKind`）：枝叶 58% / 螺旋灯带 12% / 红蓝白装饰球 10% / 顶星与星芒 3.5% / 细星尘 16.5%。颜色以 `#c96a18 → #ff9d3c → #ffc45c` 暖金橙金为主，装饰球按 42% 红 / 36% 蓝 / 22% 白穿插。

**成片高亮**：`bakeGlow()` 在树形态空间坐标上计算螺旋带与低频斑块，相邻粒子亮度接近，形成成片明暗层次：

```
band  = 0.5 + 0.5*sin(ang*3 + h*17 - r*0.4)
patch = 0.5 + 0.5*sin(ang*6 - h*9 + 1.2)
g     = 0.26 + 1.42*pow(0.68*band + 0.32*patch, 1.65)
```

`aGlow` 驱动圣诞树 / 爆炸 / 爱心的 alpha 与闪烁；星云另用 `aNebulaTone` 的中心亮核亮度场。

**四形态目标坐标（启动时一次性预计算）**

| 形态 | 构造 |
| :--- | :--- |
| 圣诞树 | 侧面积均匀采样 `v = 1 - sqrt(1-u)`（密度 ∝ r(y)），角度均匀 + 体积填充 `r = R*(1-v)^0.92 * (0.28+0.80*rand^0.72)` → 密实圆锥；主螺旋灯带、18 个装饰球球心；**正五角星顶星**：外顶点 `π/2 + k·π/5`（尖朝上）、内外半径比 `1/φ² = 0.382`，XY 平面朝屏幕 + 左右对称的 5 条星芒 |
| 爆炸 | 球面均匀方向 `u=rand*2-1, φ=rand*2π`，三层半径 9.6 / 14.4 / 20.2 + 高斯抖动，shader 侧低频漂浮 |
| 星云 | 带长尾外晕的不规则倾斜盘（`tilt 0.72 / flatten 0.34`），边缘密度连续衰减、无硬截断。13% 暖白核球 / 55% 两条对数旋臂与均匀盘（其中约 20% 走指数长尾外晕 `rr = 9 + 3.5·(-ln(1-0.955u))`）/ 6% 内侧暗尘埃 / 26% 背景星点（末 6% 为烟花段，星云下不可见，实际可见约 4800 颗）。短轴叠多频角度起伏打散椭圆，`tone` 径向淡出让外缘变暗变小。背景星点按 `spanX 28 × spanY 19` 矩形均匀铺满全屏，另有一小撮右下伴星系。配色为仙女座蓝盘/旋臂 + 暖橙核晕 + 暖白亮核。**背景恒星原地明暗交替**：段边界 `B(n) = n·1.25 + starJit(n, aSeed)`，`starJit ∈ [-0.125,0.125]` 由 `(段号, aSeed)` 哈希决定，段长 `1.0~1.5s`；`segState = mod(n,2)` 强制 0/1 交替，段内 `smoothstep` 过渡，完整明暗周期 2~3s。`twinkle = mix(1.0, 0.12+1.30·starLevel, starMask*uNebula)` 只乘 `vAlpha`，不碰 `pos` / `gl_PointSize`；`drift` 与 CPU 目标旋转都排除 `role>=2.5`，所以恒星位置固定，只有星云盘气体有极缓漂浮。圆盘绕亮核中心刚性自转（`nebulaSpin 0.12 rad/s`，约 52s 一圈）：在本地坐标做 2D 旋转再投影回盘，长轴固定、粒子沿盘流动；外晕跟随自转，背景星点不参与 |
| 爱心 | 隐函数拒绝采样全域均匀填充 97.5% + 收净的毛边 2.5%，每个 XY 点只取一个 z → 投影密度处处均匀、无中心暗洞、无厚度等值线。宽/高约 1.20（`SX 20.2 / SY 16.8`），颜色沿用 `aColor` 暖金橙金，正面恒正对屏幕朝外。点尺寸、亮度与锐利度和另外三形态完全一致，走公共的 `aSize + aGlow + uAlphaBase + FRAG 锐利圆点`；心跳是位置/亮度双脉冲，不改点尺寸与 alpha 配平 |

**弹簧积分（不瞬移）**：CPU 侧半隐式欧拉，`stiffness 135 / damping 17.0`（欠阻尼，留一点过冲回弹），每帧 `v += ((target-pos)*k - v*c)*dt; pos += v*dt`；`dt` clamp 0.033 防切后台后跳变。形态权重另做 0.18s 指数阻尼，驱动漂浮 / 染色 / 闪烁，与坐标过渡同步。星云自转在「读取目标坐标」这一步只对目标做刚性旋转，形状本身仍是启动时预计算。

**辉光但不洗白**：`NoToneMapping` + `SRGBColorSpace`；`EffectComposer: RenderPass → UnrealBloomPass → OutputPass`。配平顺序为 ① 每点 alpha（`ALPHA.base 0.62 / max 0.92`）→ ② Bloom 阈值（`0.68`，只放行灯带/顶星/成片高亮）→ ③ 曝光（`1.0`）。核心是 `#ff9d3c` 这类 R≫G≫B 的橙金，即使加色饱和也停在橙金而不是白。

**旋转与缩放边界**：`group.rotation.y` 恒为 0，图层永远不整体旋转。自转统一在 CPU 弹簧目标坐标上做：`scene._loop` 每帧 `setTreeSpin(rotation)`，`ParticleSystem.update()` 只在 `shape==='tree'` 时对目标做绕 Y 刚性旋转（跳过顶星段）；爆炸用 shader `uBurst*0.62` 低频球面漂浮，不做刚体旋转；星云 `spin` 仅在 `shape==='nebula'` 时累积，切入从 0 起、切出清零。切任意形态只是把 target 换成另一组预计算坐标，弹簧把粒子逐个拉过去 = 渐变重组，不是图层变换。缩放上限由 `scene.js _zoomLimit()` 按 `shapes.js` 的主体包围盒（0.5%~99.5% 分位，星云排除背景星点与长尾外晕）算 `safety × 0.8 × 屏幕长宽 / (主体长宽 × 透视放大)`，`safety 0.94` 为 Bloom 光晕与分位外离群粒子的校准；`_loop` 同时做居中补偿，把主体中心对齐视线中心。发散形态 1 倍下已超 80% 时上限锁 1。`group.scale` 只缩放坐标，`uZoom` 让 `gl_PointSize` 按 `sqrt(uZoom)` 跟随，`uFocusDepth` 的 `coc` 为四形态公共项。

**树尖正五角星与烟花**
- **顶星**：`buildTree()` 的 STAR 段为标准正五角星，5 个外顶点位于 `π/2 + k·2π/5`（第一个在正上方，尖朝上），内半径/外半径 = `0.382`，60% 粒子贴 10 条边让轮廓锐利、其余向中心填金粉；只在 XY 平面朝屏幕。树自转跳过顶星段，所以树转到任何角度顶星都正对屏幕。
- **星芒**：`SPARK_DIRS = [π, 3π/4, π/2, π/4, 0]` 五方向轮转（左水平 / 左上 / 正上 / 右上 / 右水平），占比 12%，每条约 20 粒；`sparkMask` 标记左右水平星芒，`symmetrizeStarSparks()` 把两者的 `aSize / aColor / aGlow / aSeed` 一一配对镜像，保证左右光线对称。
- **烟花粒子**：末尾 6%（`FIREWORK_START` 之后 1440 粒）专供烟花，`aKind = 5`（`KIND.FIREWORK`）。`bakeFirework()` 写入静态 attribute：**红黄蓝绿紫**五色按组分配主色（每组 72% 主色 + 28% 混色）、`aSize` 0.0825~0.405（屏幕约 1.8~9.0px）。这段粒子不走弹簧，`ParticleSystem._updateFireworks()` 每帧直写 `position` 末段坐标与动态 `aFireworkFade`；`computeBounds()` 排除它们，缩放上限与居中补偿不受影响；`vAlpha` 乘 `uTree`，其余三形态完全不可见。
- **节奏**：8 组按边分成两阵营（10 点 4 组 / 2 点 4 组），各自 `idle → fly → burst → idle`；一个全局调度器 `timer` 到点只从 `nextSide` 阵营挑一个空闲组放一发，然后翻转 `nextSide` → 严格左右交替，并重设 `1.5~2.5s` 随机间隔。同一时刻最多一发。方向固定为 10 点钟 150° 或 2 点钟 30°（±0.14 rad 抖动）、`speed 6.5~11.2`、`life 0.50~0.92s`、爆开**半径** `1.95~4.8`（屏幕直径约 132~326px）、`burstLife 0.65~1.25s`；从顶星尖 `(0, starY+starR)` 出发，喷射段带重力/阻力抛物线 + 尾迹，末端按 `1-exp(-t/0.16)` 放射爆开并缓慢下落淡出。`reduced-motion` 下不发射。
- 全部在原有单个 `Points`、单次 draw call 内完成；`getInfo().fireworks` 返回分组数、活跃组、累计发射次数与方向分布。

---

## 6. 手势（`src/gesture-state.js` / `gestures.js` / `one-euro.js` / `public/hand-worker.js`）

- **离线识别**：`HandLandmarker` (`runningMode: VIDEO`, `numHands: 1`) 跑在 module Worker（iOS 走主线程 CPU delegate）；`FilesetResolver.forVisionTasks('/mediapipe/wasm')` + `/models/hand_landmarker.task`。检测 / 存在 / 跟踪置信度均 0.4，GPU delegate 不可用时自动切换 CPU。
- **Worker 加载方式**：tasks-vision 1.2.3 的 FilesetResolver 依赖经典脚本注入把 `ModuleFactory` 挂到 `self`，module Worker 里没有 `importScripts`；因此 Worker 先 `fetch` + 间接 `eval` 求值 `vision_wasm_internal.js`，再给 `importScripts` 提供空实现。
- **帧泵**：桌面 `FRAME_INTERVAL 25ms`、移动端 66ms，busy 标志防堆积，`createImageBitmap(video)` 用 transfer 转移并在 `finally` 里 `close()`；`detectForVideo` 时间戳严格递增。
- **尺度处理**：MediaPipe 的 x 归一化到图像宽、y 归一化到图像高，两者尺度不同。`analyze(lms, aspect)` 先把 x 乘 `videoWidth/videoHeight` 统一尺度，之后所有判据都用「/ 掌宽」的无量纲比值，手离镜头远近不影响分类。预览画面做了 `scaleX(-1)` CSS 镜像，`palmX` 取 `1 - palm.x/aspect` 同步镜像。

**伸指判据**：`tipPalm = 指尖到掌心距离 / 掌宽`。伸展 = `tipPalm > 1.05` 且 `tipPalm > pipPalm * 1.18`；收拢 = `tipPalm < 0.90`，中间留灰区避免临界抖动。

**四手势判据**

| 手势 | 判据 |
| :--- | :--- |
| 握拳 → 圣诞树 | 0 指伸展、`avgTip < 1.00`，且 `P(0).y - P(9).y > palmWidth * 0.5`（手腕在中指根下方） |
| 露掌心 → 爆炸 | ≥3 指伸展且 `avgTip > 0.98` |
| V 字 → 星云 | 食指 + 中指伸展、无名指 + 小指收拢；`dist(8,12)/palmWidth > 0.50`（两指确实张开）；`dist(4,8)/palmWidth > 0.40`（排除比心） |
| 交错比心 → 爱心 | 见下方三条；与 V 字互斥（`&& !vSign`） |

**比心 = 拇指与食指指节线段交错**（上方两根交叉成 X、指尖分开，中/无名/小指收拢在掌内），三条同时成立：

1. `thumbIndexCross`：拇指指节段 `[[4,3],[4,2],[3,2]]` 与食指指节段 `[[8,7],[8,6],[8,5],[7,5]]` 任一配对在 2D 投影上严格内部相交（`segIntersect` 参数法，排除端点搭接/共线）；
2. `crossFront > 0.25`：交点沿 `palmForward`（`wrist(0) → middle_mcp(9)`）的前伸量 / 掌宽，用来排除握拳时的指节叠压；
3. `crossTipGap = pinchDist > 0.45`：交错时两指尖必然分开，区别于贴在一起的 OK 圈 / 握拳搭指。

两指紧贴、投影上看不出交叉时，另有替代理由 `pinchOK = pinchClose && frontAhead && (indexLead || othersFolded >= 2 || front > 0.12)`。`crossAlt`（食指×中指指节交错）只作诊断输出、不参与判定，以免抢走 V 字。

**状态机**：四个独立手势一一对应四形态（`fist→tree / open→burst / v→nebula / heart→heart`），同一手势连续 2 帧触发 + 触发后 380ms 冷却，确认途中允许夹 2 帧「未识别」不清零，不使用时序组合技。优先级 `比心 > V 字 > 握拳 > 露掌心`，只用于兜底边界态。

**连续量（左右位置 → 单向倍率）**：手掌中心 `palmX - 0.5` 经 **One Euro 滤波**（`minCutoff 1.1 / beta 0.012 / dCutoff 1.0`）+ 死区 0.035 + `rotationGain 3.2` 得到 `swing[-1,1]`（左负右正，画面边缘约 ±1），`scene._loop` 再做 `smooth 0.18s` 指数阻尼。左右只调快慢、不控方向：`rateOf(s,min,max) = 1 + (s >= 0 ? max-1 : 1-min)·s`。

| 形态 | 配置 | 角速度 / 频率（左 / 中 / 右） |
| :--- | :--- | :--- |
| 圣诞树 | `spinBase 0.42 rad/s`，`spinMin 0.8 / spinMax 1.5` | `0.336 / 0.420 / 0.629 rad/s`，恒正向，只作用于 CPU 目标坐标 |
| 爆炸 | 不参与 | shader `uBurst*0.62` 低频球面漂浮 |
| 星云 | `nebulaMin 0.8 / nebulaMax 1.5` 乘 `MOTION.nebulaSpin 0.12` | `0.096 / 0.120 / 0.180 rad/s`，方向恒逆时针 |
| 爱心 | `heartMin 0.8 / heartMax 2.0 Hz` | `0.804 / 0.987 / 2.006 Hz`，居中 1s 震动一下 |

心跳用累积相位 `uHeartPhase`（`phase += heartRate·dt`，shader 里 `fract(uHeartPhase)`），改变频率不会让 lub-dub 相位跳变。丢手超过 500ms 后 `setRotationInput(0)` + `resetZoom()` + 状态机复位，四形态回到 1 倍 / 1Hz；reduced-motion 下 `motionScale=0`，自转 / 星云 spin / 心跳相位都不累积。`palmWidth/0.16` 映射到 0.72~1.45 缩放。

**兜底**：非安全上下文、离线资源 HEAD 预检失败、权限拒绝 / 无设备 / 被占用 / 约束不满足、Worker init 12s 超时、逐帧识别报错累计 5 次、识别 6s 无响应、残缺 landmarks、WebGL 不可用 —— 全部把明确状态文字写进说明框的 `#info-status`（3.5s 自动清空）、释放摄像头 track，并降级为 `1 / 2 / 3 / 4` 或胶囊按钮手动切换。

---

## 7. 质量指标

| 项 | 结果 |
| :--- | :--- |
| 渲染 | 单次 draw call，`count 24000`，四形态 60fps |
| 依赖复现 | `npm ci` 按 `package-lock.json` 精确复现依赖，`npm run build` 可完整重建 `dist/` |
| 离线 | wasm / 模型 / 运行库全部本地副本，断网可跑 |
| 手势回归 | `src/regression.js` 合成 landmarks 全通过（`pass: true` / `crossOnlyHeart: true`） |
| 缩放 | 主体长宽各不超过屏幕 80%，树 0.873 / 爆炸 1 / 星云 0.946 / 爱心 0.993 的 zoomLimit |
| 移动端 | 触屏设备渲染像素比上限 1.5，胶囊按钮 ≥44px，iOS Safari 可用前置摄像头识别手势 |
| 控制台 | dev server 下 0 error |

> 摄像头权限请在**系统浏览器**（Chrome / Edge / Safari）打开 `http://127.0.0.1:5174/` 并允许；部分内嵌 webview 不授予摄像头权限，此时说明框状态行会给出权限拒绝提示。真机调阈值可在 console 调 `window.particleTree.setDiag(true)`，用它区分「没有 landmarks」和「有 landmarks 但判据不达标」。

---

## 8. 调试句柄

`window.particleTree.getInfo()` 返回形态、权重、drawCalls、Bloom、FPS、缩放、旋转、手势状态、`fullscreen` / `infoShow` / `clean` / `immersiveFallback` / `diag`，以及 `swing / rates{spin,nebula,heart} / heartPhase / spin / fireworks` 和 `camera`（`secure` / `ready` / `videoReady` / 帧宽高 / 是否触屏），真机排查摄像头问题时可在 console 直接读。

真机排障在地址后加 `?diag=1`：**未开启手势时**屏幕顶部显示链路诊断（安全上下文、摄像头帧、识别路径与 delegate、采集 / 发送 / 回传 / 检测到手的计数、最近错误）与实时手势判据；**开启手势后自动隐藏**，画面保持纯净。`getInfo().diagStats` 随时返回同样数据；console 的 `setDiag(true)` 只在未开启手势时生效。

`setDiag(on)` 强制诊断，`setClean(on)` 在全屏 / 沉浸态下切 `body.clean`，`setSwing(v)` 直接注入 `swing[-1,1]` 便于量化速率；`setShape() / setZoom() / setRotation() / startGesture() / stopGesture() / injectLandmarks(lms, aspect)` 可直接调用，配合 `regression.js` 导出的 `hand(kind)` 做真机阈值调试（合成手型传 `aspect = 1`，真实 landmarks 省略则用视频长宽比）。

---

## 9. 目录结构

```
particle-christmas-tree/
├── index.html                 # 纯黑画布 + 左下常驻使用说明框 + 底部控制胶囊 + 诊断 + 预览
├── vite.config.js             # 127.0.0.1:5174、three 拆包、public 离线资源不打包
├── package.json               # three 0.187.0 / @mediapipe/tasks-vision 1.2.3 / vite 6
├── public/
│   ├── hand-worker.js         # MediaPipe module Worker（ModuleFactory 兼容 / GPU→CPU / close）
│   ├── mediapipe/             # vision_bundle.mjs + wasm/ 本地离线运行库
│   └── models/                # hand_landmarker.task
└── src/
    ├── main.js                # 编排、快捷键、界面显隐、console API
    ├── style.css              # 纯黑、常驻说明框与控制胶囊、body.clean 全隐藏、窄屏
    ├── config.js              # 全部可调参数（粒子/弹簧/alpha/Bloom/手势/One Euro/烟花/SWING）
    ├── shapes.js              # 四形态预计算 + 角色/颜色/空间亮度场/正五角星顶星/烟花配色/星云外晕
    ├── particles.js           # BufferGeometry + Points + ShaderMaterial + 弹簧积分 + 烟花状态机 + 恒星明暗交替
    ├── scene.js               # renderer / camera / Bloom / 缩放上限 / 居中补偿 / 渲染循环
    ├── gesture-state.js       # 手势判据与状态机（掌宽归一化、指节交错、One Euro 前的量）
    ├── gestures.js            # 摄像头权限、离线预检、Worker 帧泵、连续量平滑、失败兜底
    ├── one-euro.js            # One Euro 滤波
    └── regression.js          # 合成 landmarks 回归与 hand(kind) 构造
```
