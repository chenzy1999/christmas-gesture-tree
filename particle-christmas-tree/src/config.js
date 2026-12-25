// 全部可调参数收口。过曝调参铁律：① 每点 alpha → ② Bloom 阈值 → ③ 最后才动曝光。
export const COUNT = 24000;                 // ≥16000 粒子，单个 Points / 单次 draw call
                                            // 加到 24000 是为了让星云背景星点铺满全屏仍够密

export const TREE = Object.freeze({
  H: 14.2, R: 5.35, turns: 5.4,          // 圆锥高 / 底半径 / 螺旋圈数
  starY: 14.95, starR: 1.25,             // 顶星高度与外接半径（略高于树尖，不浮空）
  starInner: 0.382,                      // 正五角星内/外半径比 = 1/φ²
});

// 树尖烟花：从正五角星最上面的尖，往 10 点钟 / 2 点钟方向按不规律节奏喷射。
// 末尾一段粒子专供烟花（其余形态 alpha=0 隐藏），CPU 侧每帧写坐标与动态淡出 attribute，
// 不新增 draw call、不影响四形态的弹簧目标预计算。
export const FIREWORK = Object.freeze({
  fraction: 0.06,          // 末尾 6% = 1440 粒子
  groups: 8,               // 8 组独立节奏，交错发射
  angleLeft: Math.PI - Math.PI / 6,   // 10 点钟 = 150°
  angleRight: Math.PI / 6,            // 2 点钟 = 30°
  speed: Object.freeze([6.5, 11.2]),
  life: Object.freeze([0.50, 0.92]),
  burstRadius: Object.freeze([1.95, 4.8]),  // 烟花团「半径」（世界单位），023 按 1.5 倍放大；约 2.5 倍大小差
  burstLife: Object.freeze([0.65, 1.25]),
  gravity: 5.0,                            // 抛物线更明显，最大号烟花也不会整团顶出上边界
  intervalMin: 1.5,        // 全局单发间隔下限：一次只在一边放一个烟花
  intervalMax: 2.5,        // 上限：1.5~2.5s 随机放一发，方向严格左右交替
  colors: Object.freeze(['#ff3b47', '#ffd24a', '#4aa8ff', '#48e07a', '#b06cff']),
});
export const FIREWORK_START = Math.floor(COUNT * (1 - FIREWORK.fraction));

// 弹簧积分：欠阻尼留一点过冲回弹，形态切换不瞬移
export const SPRING = Object.freeze({ stiffness: 135, damping: 17.0, maxDt: 0.033 });

// ① 每点基础亮度（加色混合下，密度高的区域靠这个限幅，避免核心洗白）
export const ALPHA = Object.freeze({ base: 0.62, boost: 0.22, max: 0.92 });
// ② Bloom 阈值：略高于普通金点的亮度，让高亮簇溢出辉光但枝叶核心维持暖金
export const BLOOM = Object.freeze({ threshold: 0.68, strength: 0.72, radius: 0.45 });
// ③ 曝光保持 1.0，不靠它救过曝
export const EXPOSURE = 1.0;

// 触屏设备降低渲染像素比上限：iPhone 的 3× DPR 叠加 24000 粒子 + Bloom 会明显掉帧
export const QUALITY = Object.freeze({ dprCap: 2.0, mobileDprCap: 1.5 });

export const GESTURE = Object.freeze({
  confirmFrames: 2,          // 同手势连续 2 帧触发：手机推理帧率低，3 帧要等太久
  cooldownMs: 380,           // 触发后 380ms 冷却，只防同一手势反复重触发
  missTolerance: 2,          // 确认途中允许夹 1~2 帧「未识别」，真机单帧抖动不清零
  fistTip: 1.00,             // 握拳平均指尖距 / 掌宽上限（握得稍松也算）
  openTip: 0.98,             // 张掌平均指尖距 / 掌宽下限（半张的手也算）
  // 伸指判据：全部以「掌宽」为尺度，不依赖绝对像素/归一化比值，适配真实 landmarks
  extendTip: 1.05,           // 指尖到掌心 / 掌宽 > 此值算伸展
  foldTip: 0.90,             // < 此值算收拢（两者之间留灰区，避免临界抖动）
  extendGain: 1.18,          // 且指尖离掌心明显远于该指 PIP
  // 韩式手指心：拇指与食指「交错」（上方两根交叉成 X），中/无名/小指收拢
  crossFront: 0.25,          // 交错点沿掌方向的前伸量 / 掌宽（握拳的叠压点在掌心附近）
  crossTipGap: 0.45,         // 交错时两指尖距离 / 掌宽下限（区别于贴在一起的 OK 圈/相扣）
  // 旧路径保留作替代理由：有些角度两指紧贴、投影上看不出交叉，仍按「靠近 + 交点靠前」判定
  pinchDist: 0.55,           // 拇食指间距 / 掌宽
  pinchFront: 0.030,         // 相扣交点沿掌方向的前伸量（乘掌宽/0.16 归一）
  pinchFrontFloor: 0.060,    // 前伸量固定下限，握拳的交点在掌心附近，到不了这个值
  heartIndexLead: 0.85,      // 食指 tipPalm > extendTip * 此系数（可替代理由之一）
  heartIndexGain: 1.30,      // 且食指 tipPalm 至少是中指的多少倍
  // 星云手势：V 字 / 剪刀手（食中指伸展并张开，无名指小指收拢）
  vSpread: 0.50,             // 食中指尖间距 / 掌宽，低于此值只是「两指并拢」
  deadZone: 0.035,           // 左右移旋转死区
  rotationGain: 3.2,         // 掌心偏移 → swing[-1,1] 的增益（画面边缘约 0.3 偏移 → 接近 ±1）
  lostMs: 500,               // 丢手超过此时长恢复默认缩放
});

// 手掌左右位置 → 速率倍率：不控制方向，只调快慢。
// swing ∈ [-1,1]：居中 0 → 1 倍，最左 -1 → min，最右 +1 → max（右半/左半各自线性）。
// 树、星云：0.8 ~ 1.5 倍，恒正向；爱心：0.8 ~ 2.0 Hz，居中 1s 震动一下。
// 爆炸不参与任何自转，保持球面漂浮。
export const SWING = Object.freeze({
  spinBase: 0.42,            // 树基准自转 rad/s（约 15s 一圈）
  spinMin: 0.8, spinMax: 1.5,
  nebulaMin: 0.8, nebulaMax: 1.5,
  heartMin: 0.8, heartMax: 2.0,     // Hz：居中 1.0（1s 一下），最右 2.0，最左 0.8
  smooth: 0.18,              // swing 指数阻尼，避免倍率抖动
});

// 形态特效：爱心心跳在 shader 顶点阶段做；星云自转在 CPU 弹簧的「目标坐标」上做。
// 关键：spin 只在星云形态内累积，切入从 0 起、切出清零 —— 切入星云只有弹簧直接聚集，
// 切到爱心也不会有绕 Z 轴回旋，而稳定在星云时盘面粒子绕亮核中心流动。
export const MOTION = Object.freeze({
  heartSqueeze: 0.055,         // 主脉冲的整体收缩幅度（收缩→回弹）
  heartThrob: 0.14,            // 沿径向的震颤幅度，让边缘有「抖」感
  heartFlash: 0.34,            // 心跳瞬间的亮度增量
  nebulaSpin: 0.12,            // rad/s，圆盘本地坐标逆时针（约 52s 一圈）
  heartCenter: Object.freeze([0.0, 6.2]),   // 爱心视觉重心，缩放/震颤以此为中心
  nebulaCenter: Object.freeze([0.0, 7.0]),  // 星云中心/自转中心，与 shapes.js buildNebula 一致
});

// 视图约束：主体长宽各最多占屏幕对应维度的 80%（上下左右各留 10% 边距）。
// 按形态的主体包围盒动态算 zoom 上限，见 scene.js _zoomLimit()。
// group.scale 以原点为中心，主体中心并不在屏幕中心，单看长宽占比仍可能顶出上/下边界；
// 因此缩放时同时做居中补偿（把主体中心对齐视线中心），80% 尺寸约束才等价于留 10% 边距。
export const VIEW = Object.freeze({
  fraction: 0.80,    // 主体长/宽占对应屏幕维度的目标上限
  safety: 0.94,      // 实测校准：Bloom 光晕 + 分位外离群粒子还会外溢约 6%，乘此系数后实际占屏 ≈80%
  centerY: 8.2,      // 相机视线中心在 z=0 平面的世界 y（与 lookAt 一致）
  minZoom: 0.62,     // 远离镜头一侧的下限
  maxZoom: 1.45,     // 绝对上限
  burstCap: 1.0,     // 发散形态 1 倍下已超 80%：不允许再放大，但默认构图不缩
});

// 星系投影：带长尾外晕与不规则边缘的倾斜椭圆盘，长轴左下→右上。坐标在 shapes.js 启动时一次性算好，
// 运行时只对「星云目标坐标」做绕中心的刚性旋转，不重算形状、不加 shader 旋转。
export const NEBULA = Object.freeze({
  tilt: 0.72,        // rad，约 41°
  flatten: 0.34,     // 短轴 / 长轴
  spanX: 28.0,       // 背景星场横向半宽（世界单位，覆盖到 zoom 0.72 的屏边）
  spanY: 19.0,       // 背景星场纵向半高
});

// One Euro 滤波（左右移→旋转）
export const ONE_EURO = Object.freeze({ minCutoff: 1.1, beta: 0.012, dCutoff: 1.0 });

export const SHAPES = Object.freeze(['tree', 'burst', 'nebula', 'heart']);
export const SHAPE_LABEL = Object.freeze({ tree: '圣诞树', burst: '爆炸', nebula: '星云', heart: '爱心' });
