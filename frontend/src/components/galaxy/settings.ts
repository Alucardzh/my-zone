// 所有可调数值集中在本文件

import { ConnectionStatus } from '@/types'

// 热度常量：半衰期以天为单位
export const HEAT_HALF_LIFE_DAYS = 30 // 热度半衰期（天）：距上次点击每经过这么长时间，热度衰减为原来的一半

// 排名迁移（阶段 3，设计 §5.7）：只有名次真的互换、且挑战者折算热度超出对方 10% 以上才迁移；
// 迁移动画 1.2 秒；悬停 / 按住 / 飞行中先排队，空闲 0.4 秒后执行
export const MIGRATION = {
  swapThreshold: 0.1, // 挑战者折算热度须超过对方 (1 + 阈值) 倍才互换（严格大于，相等不换）
  animateSeconds: 1.2, // 迁移动画时长（秒）：星球滑到新轨道、星团沿航线滑动
  idleSeconds: 0.4, // 排队的迁移在「无悬停、无按住、无飞行」持续这么久后执行（秒）
}

// 科技感加强（阶段 5，设计 §5.9 加强项 6–10）
// 彗尾轨道：星球身后渐隐光尾；聚焦时整圈轨道线保留极淡不透明度（可读性优先）
export const COMET = {
  tailSpacingFactor: 0.55, // 彗尾点间距 = 星球半径 × 该系数（亮度面板的「彗尾长度」滑杆运行时覆盖）
  tailPoints: 12, // 彗尾的点数
  tailOpacity: 0.55, // 彗尾头部的基准不透明度（沿尾部衰减）
  focusedOrbitOpacity: 0.08, // 聚焦星团时整圈轨道线保留的极淡不透明度
}
// 搜索脉冲：开始搜索与定位时从目标荡出雷达波
export const PULSE = {
  durationSeconds: 0.9, // 一圈波从出现到消失的时长（秒）
  maxRadiusPx: 120, // 波扩散到的最大半径（像素）
  rings: 2, // 波的圈数（第二圈错开 0.15s）
  color: '#63b774', // 波的颜色（品牌绿）
}
// 夜面城市灯光：可连接的星球夜面有细碎亮点，不可连接的是死星
export const NIGHTLIGHTS = {
  scale: 0.96, // 灯光层相对星球的尺寸
  opacity: 0.85, // 可连接状态的基准不透明度（带微闪烁）
  unlitOpacity: 0, // 不可连接（死星）的不透明度
  pendingOpacity: 0.25, // 未检测 / 检测中的弱光
  twinkleSpeed: 2.2, // 闪烁频率（弧度/秒）
}
// HUD 遥测：角落一行小字（星团数、星球数、会话跃迁次数），只内存计数
export const TELEMETRY = {
  updateIntervalMs: 500, // 更新节流（毫秒）——不逐帧 set 触发 Vue 重渲染
}
// 跃迁光条：镜头飞行时背景星点拉成短线
export const WARP = {
  maxStretchPx: 26, // 线的最大长度（像素）
  speedRef: 60, // 达到这个速度（世界单位/秒）线长封顶
  minSpeed: 8, // 低于这个速度不出现（静止时不拉线）
}

// 形态切换与闲置巡航（阶段 4，设计 §5.13）：集中成一个对象，以后接设置界面就改这里
export const FORM = {
  flatBelowZoom: 0.5, // 缩放比 z（镜头距离 ÷ 全景距离）低于它摊平
  solidAboveZoom: 0.75, // z 高于它恢复立体；两者之间是缓冲带（滞后判定，防临界抖动）
  morphSeconds: 1.2, // 摊平 / 展开变形动画时长（秒），easeInOutCubic
  idleSeconds: 60, // 无任何操作进入闲置巡航的时长（秒）
  cruiseSpeedDegPerSec: 0.15, // 巡航时全景环绕的角速度（度/秒）——用户 2026-12-14 定：0.3 再减半
  focusElevationDeg: 60, // 平面形态聚焦星团时镜头离水平面的仰角（度）——俯视
  recoverSeconds: 1.0, // 巡航退出时飞回保存视角的时长（秒）
}

// 星图布局常量：星球尺寸、星团内环/环距/容量、核心与展开程度、
// 星团间排布与重叠消解的迭代参数、星图包围球半径的下限与空星团的占位半径
export const LAYOUT = {
  planetRadius: 0.92,
  ringBase: 3.7,
  ringGap: 2.9,
  ringCapacityBase: 6,
  ringCapacityStep: 4,
  spreadFar: 0.75,
  clusterMargin: 1.8,
  coreBaseRadius: 1.4,
  coreGrowthPerPlanet: 0.1,
  coreGrowthCap: 8,
  homeStarRadius: 2.2,
  mapGap: 4,
  mapRadiusStep: 14,
  mapMinMargin: 6,
  mapMinRadius: 16, // 星图包围球半径的下限（世界单位）：没有星团时镜头也要退到能看见一颗大小适中的主星——按下限 2.2（主星半径）算，主星会占满整屏
  emptyClusterRadius: 3, // 空星团的占位半径（世界单位）：一个星团没有星球时也要占位，避免布局计算出现 0
  relaxSpringIterations: 120,
  relaxPolishIterations: 60,
  relaxPush: 0.6,
  relaxSpring: 0.03,
}

// 渲染参数：主星、航线与拖拽落点高亮的颜色 / 尺寸 / 不透明度，以及辉光、光照、大气、航线微粒与背景。
// 颜色为十六进制 RGB；带 Scale 的项是倍数（无单位），带 Opacity 的项是不透明度（0–1），
// 带 Px 的项是像素，本文件里一律是 CSS 像素（PICKING、LABELS、CAMERA 里的也是）：
// 点大小（routeParticleSizePx、starLayerSizesPx、dustSizePx）不随镜头距离变化，渲染时由 three 乘上像素比换算成画布像素，
// 所以在屏幕上的大小不随设备的像素比放大。「画布像素」只在 pixelRatioMax 的定义里出现（画布像素 = CSS 像素 × 像素比）
export const RENDER = {
  homeStarColor: 0xfff1d6, // 主星的颜色（暖白色），球体与光晕共用
  homeStarHaloScale: 4, // 主星光晕精灵的边长 = 主星半径（LAYOUT.homeStarRadius）× 该倍数；设计上主星要小而亮，光晕不能盖住最近的星团
  homeStarHaloOpacity: 0.85, // 主星光晕的不透明度（0–1）
  routeBaseOpacity: 0.08, // 航线的基础不透明度（0–1）：没有热度的星团就是这个亮度
  routeHeatOpacity: 0.3, // 航线的热度加成（0–1）：航线不透明度 = 基础值 + 该值 × 热度占比（该星团热度 ÷ 最热星团热度）
  coreDropScale: 1.5, // 拖拽落点的星团核心：在它本来的半径上放大到这个倍数（无单位）
  editRingColor: 0xf87171, // 编辑模式下星球外圈光环的颜色（十六进制 RGB）

  // —— 画布、后期处理与雾 ——
  clearColor: 0x05070f, // 清屏色，也是雾色（十六进制 RGB）：两处共用同一个值
  pixelRatioMax: 1.5, // 画布像素比（画布像素 ÷ CSS 像素）的上限：取设备像素比与它的较小者
  msaaSamples: 4, // 后期处理的渲染目标每个像素的多重采样数：EffectComposer 默认建的渲染目标不带多重采样，antialias 会失效
  bloomStrength: 0.9, // 辉光强度（无单位）——非聚焦的全景基准
  focusBloomStrength: 0.1, // 聚焦星团时的辉光强度：亮度面板的「聚焦辉光」滑杆写到这里
  //（运行时会被 stores/ui.ts 的 brightness 覆盖；这里只是出厂默认）
  bloomRadius: 0.6, // 辉光半径（0–1）
  bloomThreshold: 0.4, // 辉光门槛：线性亮度（0–1）超过它的像素才晕开。取 0.4 是为了让 8 种主色的星团核心都过得了门槛——最暗的主色线性亮度只有约 0.34
  fogDensity: 0.0035, // 雾密度（1 / 世界长度）：FogExp2 的雾因子是 exp(−(密度 × 镜头距离)²)，越远衰减得越快（不是按距离的平方反比）。背景（星空、星云、尘埃）不吃雾；发光体（主星、星团核心、航线微粒）也不吃雾——否则全景下雾吃掉一半亮度，冷色核心永远过不了辉光门槛。星球、航线、光晕精灵照旧吃雾

  // —— 光照：主星处一个点光源（颜色就取上面主星的 homeStarColor），加一点环境光 ——
  starLightIntensity: 2.2, // 点光源的强度：不随距离衰减，远近星团的星球一样亮
  ambientColor: 0x93a5c8, // 环境光的颜色（偏蓝的灰）
  ambientIntensity: 0.25, // 环境光的强度：星球的夜面不是纯黑

  // —— 星球的大气边缘光、光晕，星团核心的光晕 ——
  atmosphereScale: 1.12, // 大气网格放大到星球半径的倍数（无单位）
  atmosphereOpacity: 0.8, // 大气边缘光的不透明度（0–1）
  atmospherePower: 1.5, // 大气边缘光的幂（无单位），幂的是「法线朝向镜头的程度」：越大，亮圈越贴着轮廓
  haloScale: 2.4, // 星球光晕精灵的边长 = 星球半径（LAYOUT.planetRadius）× 该倍数
  haloOpacityScale: 0.4, // 星球光晕的不透明度乘上的系数：光感主要交给辉光，贴图光晕减弱
  coreHaloOpacity: 0.25, // 星团核心的大光晕的不透明度（0–1）
  coreEmissiveBase: 1.3, // 星团核心自发光的基准：加上呼吸（± coreEmissivePulse）后是 1.2–1.4。取得比原来高、呼吸取得比原来小，是为了让最暗的主色（线性亮度约 0.34）在任何相位都过得了辉光门槛：0.34 × 1.2 = 0.41 > 0.4（核心不吃雾，全景里也成立）
  coreEmissivePulse: 0.1, // 星团核心自发光的呼吸幅度（无单位）
  coreFocusScale: 0.3, // 用户 2026-12-14：聚焦星团核心再压暗（0.6 时画面正中仍是刺眼亮光）
  planetFocusScale: 0, // 镜头贴近某个星团时，它里面星球的亮度直接关掉（用户 2026-12-14：0.175 还是太亮，聚焦时全灭、只留图标与标注） // 镜头贴近某个星团时，它的核心自发光乘上的倍数（1 = 不变）；实际乘的是 1 − (1 − 该值) × 接近度。核心在全景里晕开，贴近之后是一块平的圆盘——不调暗的话聚焦画面正中是一团刺眼的亮光，压住旁边的星球和标注（与主星的 homeStarFocusScale 是同一个办法）

  // —— 聚焦时的主星调光：主星在星团正后方，光晕会压过星球和标注 ——
  homeStarFocusScale: 0.5, // 聚焦时主星球体的颜色与光晕不透明度乘上的倍数（1 = 不变）
  homeStarFocusSeconds: 0.6, // 主星调光的过渡时间常数（秒）：球体颜色与光晕不透明度一起过渡

  // —— 航线微粒：每条航线上若干颗，从主星流向星团 ——
  routeParticlesPerRoute: 6, // 每条航线上的微粒数
  routeParticleSizePx: 3, // 微粒的点大小（像素）
  routeParticleSpeedMin: 0.04, // 没有热度的航线上微粒的速度（每秒走完航线的比例，即 次 / 秒）
  routeParticleSpeedMax: 0.25, // 最热的航线上微粒的速度（次 / 秒）
  routeParticleBrightnessMin: 0.06, // 没有热度的航线上微粒的亮度：星团主色 × 该系数
  routeParticleBrightnessMax: 1.4, // 最热的航线上微粒的亮度：星团主色 × 该系数。取 1.4 是为了让冷色主色的微粒也过得了辉光门槛：约 0.34 × 1.4 = 0.48 > 0.4（微粒不吃雾，全景里也成立）

  // —— 背景：三层星空、星云、尘埃。全部确定性生成，材质不吃雾 ——
  // 镜头离星图中心最远约 490（全景距离 × 1.6 + 包围球半径 × 1.3，公式见 core/framing.ts 的 cameraReachFor），最近的一层要放在镜头够不着的地方：
  // 镜头穿过去之后，朝星图看的那一侧就没有近层星星了。星图更大（或画面更窄）时镜头退得更远，
  // 整片背景按比例放大（backgroundReachMargin，见 core/backgroundScale.ts）。
  // 下面五个按层排列的数组必须一样长
  starLayerRadii: [520, 1000, 1800], // 三层星空的半径（世界单位），由近到远；第一层就是「最近的一层」
  starLayerCounts: [1200, 1600, 2200], // 各层的星点数，由近到远
  starLayerSizesPx: [2.2, 1.6, 1.2], // 各层星点的大小（像素），逐层递减
  starLayerOpacities: [0.38, 0.35, 0.22], // 各层星点的不透明度（0–1），逐层递减；都不超过辉光门槛 0.4，星点不参与辉光（第一层原先是 0.5：白星点 × 0.5 会过门槛，几千颗一起晕开）
  starLayerSpinRates: [0.006, -0.0025, 0.001], // 各层绕 Y 轴的角速度（弧度 / 秒），正负号是转向
  starColors: [0xffffff, 0xdbe7ff, 0xfff2d9, 0xffd9ad, 0x9fb3d1], // 星点的颜色（白、偏蓝、偏暖、偏橙，和一种暗的蓝灰），每颗按哈希取一种
  backgroundReachMargin: 1.2, // 镜头够得到的距离（StarScene.cameraReach）之外再留的余量（倍数）：最近一层星空的半径至少要有「够得到的距离 × 该值」，不够时整片背景按比例放大。默认数据下够得到的距离约 490，× 1.2 = 588 比第一层的 520 大，背景放大约 1.13 倍
  nebulaCount: 8, // 星云精灵的个数
  nebulaRadius: 1500, // 星云到星图中心的距离（世界单位）
  nebulaScaleMin: 900, // 星云精灵的边长下限（世界单位）
  nebulaScaleMax: 1500, // 星云精灵的边长上限（世界单位）
  nebulaOpacityMin: 0.06, // 星云的不透明度下限（0–1）
  nebulaOpacityMax: 0.12, // 星云的不透明度上限（0–1）
  nebulaAspectMin: 0.55, // 星云精灵的高度压到宽度的下限（0–1，1 = 不压）：扁一些像云带
  nebulaVignetteStart: 0.6, // 星云贴图从半径的多大处（0–1）开始向边缘压暗：光斑会伸到画布边缘，不压掉的话精灵会露出一条方边
  nebulaColors: [0x2563eb, 0x7c3aed, 0x0ea5e9, 0xdb2777, 0x4f46e5, 0x0d9488, 0x9333ea, 0x0891b2], // 星云的颜色，每团取一种
  dustCount: 400, // 尘埃点数
  dustRadius: 160, // 尘埃分布的半径（世界单位，以星图中心为球心）
  dustSizePx: 1.8, // 尘埃的点大小（像素）
  dustOpacity: 0.35, // 尘埃的不透明度（0–1）；尘埃的颜色也取 starColors
  dustSpinRate: 0.012, // 尘埃绕 Y 轴漂移的角速度（弧度 / 秒）
  dustDriftAmplitude: 3, // 尘埃整体上下漂移的幅度（世界单位）
  dustDriftFrequency: 0.05, // 尘埃整体上下漂移的角频率（弧度 / 秒）
}

/** 一种星球连接状态的配色与动画参数（五种状态各一条，见 PLANET_STATUS） */
export interface PlanetStatusVisual {
  color: number // 球体的颜色（十六进制 RGB）
  emissive: number // 自发光的颜色（十六进制 RGB）
  emissiveIntensity: number // 自发光的强度（无单位）
  halo: number // 光晕的颜色（十六进制 RGB）；备用链接光环、检测扫描环也取它
  haloOpacity: number // 光晕的不透明度（0–1）
  scale: number // 星球的基础缩放（无单位，1 = 原尺寸）
  spin: number // 自转的角速度（弧度/秒）
  bob: number // 上下浮动的幅度（世界单位）
}

// 星球连接状态的配色与动画：场景（StarScene）只从这里取，按连接状态查
export const PLANET_STATUS: Record<ConnectionStatus, PlanetStatusVisual> = {
  // 可连接
  [ConnectionStatus.AVAILABLE]: { color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 0.85, halo: 0x34d399, haloOpacity: 0.8, scale: 1.06, spin: 0.9, bob: 0.14 },
  // 备用链接可连接
  [ConnectionStatus.BACKUP_AVAILABLE]: { color: 0x34d399, emissive: 0x0ea5e9, emissiveIntensity: 0.7, halo: 0x60a5fa, haloOpacity: 0.7, scale: 1.04, spin: 0.8, bob: 0.12 },
  // 不可连接：灰色、死气沉沉——几乎不自转、无光晕、不浮动。
  // 自发光取状态色本身：这两种灰色星球的夜面靠自发光保底（原因见下面「未检测」那一条），比「未检测」更暗，不晕开
  [ConnectionStatus.UNAVAILABLE]: { color: 0x4b5563, emissive: 0x4b5563, emissiveIntensity: 0.9, halo: 0x6b7280, haloOpacity: 0.04, scale: 0.9, spin: 0.04, bob: 0 },
  // 检测中
  [ConnectionStatus.CHECKING]: { color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.1, halo: 0xfbbf24, haloOpacity: 0.6, scale: 1.08, spin: 3.4, bob: 0.05 },
  // 未检测：自发光取状态色本身，夜面靠它保底。聚焦时镜头在星团外侧回望主星，看到的是星球的夜面；
  // 夜面只剩环境光，灰色的星球在真实截图里是一个个黑点（新装的用户全部星球都是「未检测」）。
  // 朝阳一面线性亮度约 0.39，低于辉光门槛 0.4，不晕开
  [ConnectionStatus.UNTESTED]: { color: 0x93a6c8, emissive: 0x93a6c8, emissiveIntensity: 0.4, halo: 0x94a3b8, haloOpacity: 0.24, scale: 1, spin: 0.45, bob: 0.04 }
}

// 轨道相机常量：视场角、远裁剪面与交互灵敏度、极角限制、平滑与惯性、
// 距离范围、默认视角、取景与飞行时长（角度单位为度，时长单位为秒，far 是世界单位）
export const CAMERA = {
  fov: 45, // 垂直视场角（度）
  far: 4000, // 远裁剪面（世界单位）：背景没放大时，最远一层星空（1800）加上镜头能退到的距离也在这以内；背景放大时它按同一个倍数放大（见 StarScene.fitBackground）
  orbitSensitivity: 0.005, // 轨道旋转灵敏度（弧度/像素）
  polarMinDeg: 8, // 极角下限（度，从 +Y 量起，防止翻到正上方穿帮）
  polarMaxDeg: 172, // 极角上限（度，防止翻到正下方穿帮）
  smoothRate: 10, // 镜头平滑跟随速率（1/秒）
  inertiaKeepPerSecond: 0.02, // 松手后惯性每秒保留的比例（0–1）
  inertiaWindowSeconds: 0.1, // 松手时的角速度按最近这么长时间内的拖动量估算（秒）
  inertiaMaxRadPerSecond: 4, // 松手后余势的角速度上限（弧度/秒）
  inertiaStopRadPerSecond: 0.02, // 余势的角速度衰减到这个值（弧度/秒）以下就归零：不归零的话目标值会以看不见的速度一直变，镜头永远到不了静止
  pinchMinDistancePx: 8, // 双指距离小于这个值时不缩放（像素）；上一次的距离就在这个值以内时，张开的那一下也不缩放
  pinchStepLimit: 2, // 双指单次缩放比值的上限（无单位）：比值钳在它的倒数与它之间
  wheelZoomStep: 1.12, // 滚轮缩放一步的距离倍数（无单位）：向下滚拉远到这个倍数，向上滚推近取它的倒数，一进一出正好抵消
  panFactor: 0.0016, // 平移系数（目标点位移 = 系数 × 屏幕像素位移 × 镜头距离）
  minDistance: 3, // 镜头最近距离（世界单位）
  maxDistanceFactor: 1.6, // 镜头最远距离 = 全景距离 × 该因子（无单位）
  targetLimit: 1.3, // 目标点离星图中心的最远距离 = 全图包围球半径 × 该因子（防止平移出星图）
  defaultPolarDeg: 62, // 默认极角（度）
  defaultAzimuthDeg: -35, // 默认方位角（度）
  focusFill: 0.7, // 聚焦单个星团时，星团占视口较短一边的比例（0–1）
  overviewPadding: 1.05, // 全景取景时布局外扩边距系数（无单位）
  flightSeconds: 1.2, // 镜头飞行（聚焦/全景过渡）时长（秒）
  focusOffsetDeg: 15, // 聚焦时镜头方向从「沿航线」向上升起的角度（度）：主星在星团正后方，升起之后它的光晕不至于正压在星团上
  lockedTargetOffset: 0.6, // 锁定星球时镜头目标点从星团中心向星球偏移的比例（0–1，1 = 正对星球）：设计 §5.3「目标点向被锁定的星球偏移 60%」——星球留在画面里、星团还能看到
}

// 时间膨胀常量：镜头接近星团时的时间流速与视觉过渡。
// nearRadii/farRadii 以「镜头距离 ÷ 星团半径」的倍数为单位，其余为比例（无单位）
export const DILATION = {
  nearRadii: 3, // 接近区起点：距离 ≤ 星团半径的 3 倍时接近度为 1
  farRadii: 12, // 接近区终点：距离 ≥ 星团半径的 12 倍时接近度为 0
  nearTimeScale: 0.04, // 贴近时的时间流速（1 = 原速，越小越接近静止）
  orbitLineNear: 0.22, // 贴近时轨道线的不透明度（0–1）
  iconFar: 0.5, // 远处星球图标的不透明度（0–1）
  iconNear: 1, // 贴近时星球图标的不透明度（0–1）
  hoverClusterTimeScale: 0.15, // 悬停星团时的时间流速（1 = 原速）
  hoverLockSeconds: 0.15, // 悬停星球时，速度倍率指数平滑降到 0 的时间常数（秒）
}

// 星球公转常量：基础角速度、逐环递减与浮动频率（orbitBaseSpeed / bobFrequency 单位弧度/秒，orbitRingSlowdown 无单位）
export const ORBIT = {
  orbitBaseSpeed: 0.32, // 最内环（0 号环）的公转角速度（弧度/秒）；越靠外的环按 orbitRingSlowdown 递减
  orbitRingSlowdown: 0.4, // 每往外一环，分母加上这个数：第 n 环的速度 = orbitBaseSpeed ÷ (1 + n × 该值)
  ringPhaseOffset: 0.8, // 环间相位偏移（弧度）：相邻两环的起始角度错开这么多，避免上下两环的星球连成一条直线
  bobFrequency: 1.3, // 星球上下浮动的角频率（弧度/秒）
}

// 屏幕拾取常量：可点半径与点击/拖拽判定（单位：像素；planetScale 与 orbitSamplePoints 无单位）
export const PICKING = {
  planetMinPx: 16, // 贴近时星球的最小可点半径（像素，太小也能点中）；远离时过渡到 planetMinFarPx，见 core/picking.ts 的 planetMinHitRadius
  planetMinFarPx: 8, // 镜头远离时星球的最小可点半径（像素）；固定的 16 像素会盖住全景下的星团核心，见设计文档 §5.6
  planetScale: 1.25, // 可点半径 = 渲染半径 × 该系数（无单位）
  planetPadPx: 4, // 可点半径在渲染半径之外的额外余量（像素）
  clusterCorePx: 20, // 星团核心的命中半径（像素）
  dragThresholdPx: 8, // 鼠标：位移超过该值判定为拖拽而非点击（像素）
  touchDragThresholdPx: 12, // 触屏：位移超过该值判定为拖拽而非点击（像素）
  dropTargetPx: 120, // 拖放时判定吸附目标的距离（像素）
  orbitSamplePoints: 8, // 轨道盘在屏幕上的半径取最外环上这么多采样点的屏幕距离的最大值
}

// 标注常量：候选门槛、避让参数、字号与排布优先级。
// 单位：anchorGapPx / leaderPx / padding / obstaclePlanetPx / maxWidthPx / clusterFontPx / planetFontPx 为 CSS 像素，
// fadeRate 为 1/秒，letterSpacing 为 em（相对字号）；其余无单位
export const LABELS = {
  planetCandidateProximity: 0.3, // 星球标注成为候选所需的接近度门槛（0–1）
  padding: 4, // 标注矩形避让时四周外扩的边距（像素）
  fadeRate: 8, // 标注淡入/淡出速率（1/秒）：不透明度每秒最多变化这么多
  maxWidthPx: 220, // 标注节点的最大宽度（像素，超出截断成省略号）
  anchorGapPx: 6, // 星团标注的顶边与核心可见轮廓下缘之间的空隙（像素）
  leaderPx: 10, // 星球标注的顶边与星球屏幕半径下缘之间的空隙（像素）：引线画在这段空隙里
  obstaclePlanetPx: 14, // 屏幕半径超过这个值的星球才作为障碍圆参与标注避让（像素）
  clusterFontPx: 12, // 星团标注的字号（像素）
  planetFontPx: 11, // 星球标注的字号（像素）
  letterSpacing: '0.08em', // 标注的字间距（em，相对字号）

  heatWeight: 1e6, // 优先级里折算热度的权重：每 1 点折算热度折合的像素数（无单位）
}

// 搜索筛选的幽灵化：输入即筛选时，无匹配星球的星团与不匹配的星球暗成「幽灵」而不是隐藏，保留方位感（设计文档 §5.8）
export const GHOST = {
  // 幽灵不透明度（0–1）：不匹配星球的淡化目标（dimTarget），也是幽灵星团的核心自发光、核心光晕、
  // 轨道线、星云、航线细线与航线微粒的亮度缩放目标
  planetOpacity: 0.08,
}

// 快速定位的结果列表与输入节奏（设计文档 §5.8）
export const SEARCH = {
  maxRows: 8, // 结果列表最多渲染的行数，超出部分在容器内滚动
  debounceMs: 120, // 搜索词变化的防抖间隔（毫秒）：连续输入只在停顿这么久后重算筛选集（Task 6 用在 watch 上）
}

// 瞄准框常量：锁定星球时盖在它上面的角括号图层（scene/Reticle.ts）。
// 单位：sizePx / cornerLenPx / cornerGapPx / strokeWidthPx / labelFontPx / sublabelFontPx 为 CSS 像素，
// enterSeconds / fadeSeconds 为秒，color 是十六进制色值（--primary-400 的值），其余无单位
export const RETICLE = {
  sizePx: 44, // 收拢完成后的基准边长（像素）：角括号分布半径不小于它的一半
  cornerLenPx: 12, // 单个角括号每条边的长度（像素）
  cornerGapPx: 8, // 角括号在角上的退让距离（沿两条边各退这么多，像素）——括号不顶着边框画
  strokeWidthPx: 2, // 角括号线条的粗细（像素）
  enterSeconds: 0.35, // 入场收拢动画的时长（秒）：从 sizePx × 2.2 收拢到 sizePx
  fadeSeconds: 0.25, // 淡出时长（秒）：hide 之后不透明度渐隐，到时把 DOM 收起来
  color: '#63b774', // 角括号与文字的主色（品牌绿 --primary-400）
  labelFontPx: 12, // 星球名的字号（像素）
  sublabelFontPx: 11, // 主机名的字号（像素）
}
