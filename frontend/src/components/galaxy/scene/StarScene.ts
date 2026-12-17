// three.js 星图场景：布局落地、每帧更新、投影与渲染，外加每帧算出 DOM 标注图层的标注帧。
// 本模块不读 store、不碰 Vue 状态：数据由 GalaxyView 组装成 SceneData 传进来。

import * as THREE from 'three'
import { ConnectionStatus } from '@/types'
import {
  NIGHTLIGHTS,
  CAMERA,
  COMET,
  DILATION,
  FORM,
  GHOST,
  LABELS,
  MIGRATION,
  LAYOUT,
  ORBIT,
  PICKING,
  PLANET_STATUS,
  RENDER,
  type PlanetStatusVisual
} from '../settings'
import { accentForCategory } from '../accents'
import { backgroundScaleFor } from '../core/backgroundScale'
import { vec3, type Vec3 } from '../core/vec'
import {
  assignOrbits,
  carryOrbitPhase,
  coreRadius,
  orbitSpeedFor,
  packRings,
  rankPlanets,
  ringRadius,
  slotAngle,
  type OrbitHistory,
  type OrbitSlot
} from '../core/clusterOrbits'
import { iconOpacityFor, orbitLineOpacityFor, proximityForView, smoothToward, spreadFor, timeScaleFor } from '../core/dilation'
import { cameraReachFor, focusDistanceFor, overviewDistanceFor } from '../core/framing'
import { decayHeat } from '../core/heat'
import { labelKey, type LabelObstacle, type Obstacle, type RectObstacle } from '../core/labelLayout'
import { type ClusterMigration, type PlanetMigration } from '../core/ranking'
import { flatPositions } from '../core/flatLayout'
import { clusterSpecsFrom, heatShare, layoutStarMap } from '../core/starMapLayout'
import { clampPolar, offsetDirection, sphericalFromDirection } from '../core/spherical'
import {
  orbitDiscRadius,
  planetMinHitRadius,
  silhouetteRadius,
  type ClusterScreen,
  type Pick,
  type PlanetScreen,
  type ScreenPoint
} from '../core/picking'
import { overviewStateFor, type CameraRig, type CameraRigBounds, type CameraState } from '../core/cameraRig'
import { LabelLayer, type LabelFrame, type LabelItem } from './LabelLayer'
import { createReticle, type Reticle } from './Reticle'
import { createReticlePulse, type ReticlePulse } from './ReticlePulse'
import { createAtmosphereMaterial } from './atmosphere'
import {
  createCharSprite,
  createNightLightsTexture,
  createPlanetTexture,
  createHaloTexture,
  type Disposable
} from './assets'
import { createBackground, type Background } from './background'
import { createPostProcessing, type PostProcessing } from './effects'
import { RouteParticles, type RouteParticleRoute } from './routeParticles'
export interface SceneCategory {
  id: number
  name: string
  sortOrder: number
  visible: boolean
}

export interface SceneWebsite {
  id: number
  categoryId: number
  name: string
  icon?: string
  sortOrder: number
  heat: number
  heatAt: number | null
  status: ConnectionStatus
}

export interface SceneData {
  categories: SceneCategory[]
  websites: SceneWebsite[]
  now: number
}

/** screenPoints() 的返回：镜头前方的星球（带它所在星团的 id）与星团，坐标是相对画布左上角的 CSS 像素 */
export interface ScenePoints {
  planets: Array<PlanetScreen & { clusterId: number }>
  clusters: ClusterScreen[]
}

/** 聚焦标牌的数据（clusterSummary 的返回）：星团名称、星球数与各连接状态的数量（只含非零的） */
export interface ClusterSummary {
  name: string
  planetCount: number
  statusCounts: Array<{ status: ConnectionStatus; count: number }>
}

/**
 * 调试信息：浏览器控制台里读镜头、悬停与各个星团/星球的世界位置和屏幕位置。
 * 只列显示着的星团和它们的星球：隐藏的分类只占位，不画也不参与拾取。
 * behind 为 true 的条目在镜头背后，它的 screen 三项都是 0。
 */
export interface StarMapDebug {
  camera: CameraState
  zoomRatio: number
  flying: boolean
  hover: Pick
  // 渲染状态：画布的像素比、已经渲染的帧数、上一帧渲染的耗时（毫秒）；页面隐藏时 frames 不再增加
  pixelRatio: number
  frames: number
  frameMs: number
  clusters: Array<{
    id: number
    name: string
    // 星团核心的世界坐标
    position: Vec3
    radius: number
    // 按热度排出的名次，0 = 离主星最近
    rank: number
    // 星团主色（#rrggbb），与侧边栏里该分类前的圆点同色
    accent: string
    // 接近度（0 = 镜头远离，1 = 贴近）：按镜头到星团中心的距离与画布宽高比算，取最近一帧的值
    proximity: number
    // 这个星团的时间流速倍率（1 = 原速）；悬停在星团上时已经乘了进一步放慢的系数
    timeScale: number
    behind: boolean
    screen: { x: number; y: number; radius: number }
  }>
  planets: Array<{
    id: number
    name: string
    clusterId: number
    position: Vec3
    // 当前所在环的世界半径 = 环的基础半径 × 星团的展开程度（聚焦时最内环 3.7，全景时 2.775）
    orbitRadius: number
    // 这颗星球实际的速度倍率 = 所在星团的 timeScale × 悬停锁定（被悬停时平滑降到 0）
    timeScale: number
    behind: boolean
    screen: { x: number; y: number; radius: number }
  }>
}

/** 某个连接状态的配色与动画参数：查 settings.ts 里的 PLANET_STATUS */
const statusVisual = (status: ConnectionStatus): PlanetStatusVisual => PLANET_STATUS[status]

/**
 * 星团幽灵化的亮度缩放（0–1，1 = 原样）：按 (1 − ghostLevel × (1 − GHOST.planetOpacity)) 缩放。
 * ghostLevel 是平滑逼近的过渡态（0 = 原样、1 = 完全幽灵），所以双向都是渐变——ghost 翻回 false
 * 时 ghostLevel 从 1 平滑降回 0，缩放跟着渐亮，不硬切。cluster 缺省（微粒所属的星团不在场景里，
 * 类型上的可能）时按原样算。
 */
function clusterGhostScale(cluster: { ghostLevel: number } | undefined): number {
  if (!cluster) return 1
  return 1 - cluster.ghostLevel * (1 - GHOST.planetOpacity)
}

/** 重建场景时按星球 id 续上的状态（见 setData）：不续的话它们都归零，星球会跳一下 */
interface PlanetState {
  // 上下浮动与闪烁的相位
  phase: number
  // 浮动用的局部时钟（秒）
  bobTime: number
  // 搜索淡化的当前程度（1 = 不暗，越小越暗）
  dim: number
}

interface PlanetNode {
  id: number
  name: string
  clusterId: number
  group: THREE.Group
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
  // 大气边缘光：颜色每帧跟着 material.color 走
  atmosphereMaterial: THREE.ShaderMaterial
  haloMaterial: THREE.SpriteMaterial
  backupRingMaterial: THREE.MeshBasicMaterial
  editRingMaterial: THREE.MeshBasicMaterial
  scanRing: THREE.Mesh
  scanMaterial: THREE.MeshBasicMaterial
  iconSprite: THREE.Sprite
  // 所在的环（0 = 最内环）。环的基础半径是 ringRadius(ring, 1)，实际半径再乘所在星团的 spread
  ring: number
  // 建它时所在槽位的基础角（弧度）：重建时 carryOrbitPhase 用「公转角 − 它」算这颗星球相对槽位转过了多少
  slotAngle: number
  // 当前的公转角（弧度）：每帧累加；建节点时的初值由 carryOrbitPhase 按 id 续上
  orbitAngle: number
  orbitSpeed: number
  // 进行中的排名迁移（阶段 3，设计 §5.7）：null = 不在迁移中。迁移把「基础角（slotAngle）与环半径」
  // 从旧值插值到新值，公转角相对槽位的 delta 不变——星球平滑滑到新轨道，相对位置不变。
  // 动画走完把 ring / slotAngle / orbitSpeed 落成目标值并清掉本字段；重建（setData）会换掉全部节点，随之作废
  migration: {
    fromSlotAngle: number
    toSlotAngle: number
    fromSpeed: number
    toSpeed: number
    fromRadius: number
    toRadius: number
    elapsed: number
  } | null
  // 夜面城市灯光（阶段 5，§5.9-8）：贴着星球的一层灯点贴图 Mesh（共享几何体与贴图），
  // 每帧按「星球 → 主星」方向把灯点半球转到背离主星的一侧；不透明度按连接状态与搜索淡化
  nightLights: THREE.Group
  nightLightsMaterial: THREE.MeshBasicMaterial
  // 彗尾（阶段 5，§5.9-6）：星球身后的渐隐光尾。points 的几何体在 createPlanet 建好
  // （tailPoints 个顶点，复用 Float32Array 每帧重写位置与颜色）；材质 additive、不吃雾
  tail: {
    points: THREE.Points
    positionAttribute: THREE.BufferAttribute
    colorAttribute: THREE.BufferAttribute
  }
  // 悬停锁定的速度倍率：1 = 跟着所在星团的流速，0 = 停住；每帧向目标平滑逼近
  hoverScale: number
  // 浮动用的局部时钟（秒），跟着所在星团的时间流速与自己的悬停锁定推进
  bobTime: number
  // 折算到 setData 那一刻的热度：标注的排布优先级用
  heat: number
  // 它在标注图层里的 key（planet:<id>）：建节点时拼好，每帧算标注帧直接用
  labelKey: string
  status: ConnectionStatus
  dim: number
  dimTarget: number
  phase: number
  dragging: boolean
}

interface ClusterNode {
  id: number
  name: string
  // group.visible 为 false 表示这个分类被隐藏：整组只是占位，不显示、不拾取、不计入包围球、不画航线
  group: THREE.Group
  core: THREE.Mesh
  coreMaterial: THREE.MeshStandardMaterial
  // 核心的基准半径（随星球数变大）
  coreRadius: number
  center: THREE.Vector3
  // 轨道面在世界坐标里的法向（也就是这个星团的航线方向）；聚焦这个星团时的镜头方位按它算
  axis: THREE.Vector3
  // 星团组旋转的逆：建组时按 group.quaternion 算好，之后不再变（rootGroup 不带变换）。
  // 星球的图标精灵挂在星团组下，「星球指向镜头」的世界方向要乘它才是局部偏移（见 update）
  inverseQuaternion: THREE.Quaternion
  // 星团包围半径（最外环之外再留一圈余量）
  radius: number
  // 最外环的基础半径（spread = 1 时），也就是轨道盘的大小；没有星球时为 0
  orbitRadius: number
  // 星球数：标注上的「星球数」与聚焦标牌用
  planetCount: number
  // 折算到 setData 那一刻的热度（各星球之和）：标注的排布优先级用
  heat: number
  // 它在标注图层里的 key（cluster:<id>）：建节点时拼好，每帧算标注帧直接用
  labelKey: string
  // 按热度排出的名次，0 = 离主星最近
  rank: number
  accent: string
  // 时间膨胀：每帧按镜头到星团中心的距离重算，这里存最近一帧的值。
  // proximity 是接近度（0 = 远离，1 = 贴近）；timeScale 是时间流速倍率（1 = 原速），
  // 悬停在这个星团上时已经乘了 DILATION.hoverClusterTimeScale
  proximity: number
  timeScale: number
  // 环的展开程度：星球与轨道环的实际半径 = 基础半径 × spread
  spread: number
  // 轨道环，每环一条线；几何体是基础半径，展开靠缩放
  orbits: Array<{ line: THREE.LineLoop; material: THREE.LineBasicMaterial }>
  // 搜索筛选的幽灵化：这个星团是否变幽灵（无匹配星球时，见 setDimmed）。初值 false，setDimmed 每次重设
  ghost: boolean
  // 幽灵化的当前程度（0 = 原样，1 = 幽灵目标）：每帧按 0.12 平滑逼近（与星球淡化一致）。
  // 核心自发光、核心光晕、轨道线、星云、航线与航线微粒按它缩放，只改透明度，不改几何与拾取
  ghostLevel: number
  // 核心光晕精灵：幽灵化时与核心一起压暗（建组时挂上，之后不换）
  coreHalo: THREE.Sprite
  // 星云精灵与其基准不透明度：幽灵化时按「基准 × 幽灵缩放」重写，基准存着免得逐帧累乘（建组时挂上，之后不换）
  nebula: THREE.Sprite
  nebulaBaseOpacity: number
  // 航线细线（主星 → 星团核心）的材质与基准不透明度：幽灵化时与航线微粒一起压暗。
  // 隐藏的分类不画航线，为 null
  routeLine: { material: THREE.LineBasicMaterial; baseOpacity: number } | null
  // 航线细线的几何体（两个顶点：原点与中心）：星团迁移时每帧改写第二个顶点。隐藏的分类为 null
  routeGeometry: THREE.BufferGeometry | null
  // 立体落位（§5.13）：迁移完成后的世界坐标（迁移动画期间每帧更新）——摊平插值的「形态 A」
  solidPosition: THREE.Vector3
  // 平面落位（§5.13）：方位角与水平距离保持、高度归零、平面内松弛推开（core/flatLayout）
  flatPosition: THREE.Vector3
  // 聚焦时星团内星球的压暗程度（阶段 5 后用户反馈）：0 = 原样，1 = 压足（RENDER.planetFocusScale）。
  // 每帧向目标平滑逼近——聚焦进入 / 离开时星球亮度平滑过渡
  focusDim: number
  // 星球循环读的「亮度压暗系数」：1 = 原样，planetFocusScale = 压足。由 focusDim 每帧算出
  focusScaleFactor: number
  // 摊平动画（阶段 4）：null = 不在变形中。位置与轨道面朝向按 easeInOutCubic 在立体 / 平面两套值之间插值；
  // toFlatness 是本次动画的目标（0 = 立体，1 = 平面）。动画结束 currentFlatness 落成目标值并清掉本字段
  flatMorph: {
    fromFlatness: number
    toFlatness: number
    elapsed: number
  } | null
  // 当前的摊平程度（0 = 立体，1 = 平面）：变形动画的起点 / 终点记录
  currentFlatness: number
  // 进行中的星团迁移（阶段 3）：null = 不在迁移中。位置沿「旧位置 → 新位置」直线插值，
  // 航线细线端点与微粒终点每帧跟着写。动画走完清掉；重建随之作废
  migration: {
    fromPosition: THREE.Vector3
    toPosition: THREE.Vector3
    elapsed: number
  } | null
}

export class StarScene {
  readonly camera: THREE.PerspectiveCamera

  // 调试用：挂上镜头状态机后 debugState() 才报得出镜头；由 GalaxyView 赋值
  rig: CameraRig | null = null

  // DOM 标注图层：attachLabels 之后才有值；没挂图层时场景照常渲染，只是没有标注
  private labelLayer: LabelLayer | null = null
  // DOM 瞄准框图层：attachReticle 之后才有值；不属于场景数据——setData / clearObjects 不动它，
  // 显隐与跟随由锁定状态驱动（Task 4 接锁定数据后生效）
  private reticleLayer: Reticle | null = null
  // 搜索脉冲图层（阶段 5）：同上，不属于场景数据；pulseAt 由 GalaxyView 在搜索开始 / 定位时调用
  private pulseLayer: ReticlePulse | null = null
  private focusedCategoryId: number | null = null

  private readonly renderer: THREE.WebGLRenderer
  // 跃迁光条用的上一帧镜头位置（阶段 5）：update 里每帧差分出速度
  private readonly lastCameraPosition = new THREE.Vector3()
  // 后期处理（辉光）、背景（星空、星云、尘埃）与航线微粒：都不随数据重建，dispose 时释放
  private readonly post: PostProcessing
  private readonly background: Background
  private readonly routeParticles = new RouteParticles()
  // 背景当前放大到的倍数（1 = 没放大，此时远裁剪面就是 CAMERA.far）；缩放量变了才动背景与远裁剪面
  private backgroundScale = 1
  private readonly world = new THREE.Scene()
  private readonly rootGroup = new THREE.Group()
  private readonly shared = {
    planetGeometry: new THREE.SphereGeometry(LAYOUT.planetRadius, 40, 28),
    coreGeometry: new THREE.SphereGeometry(1, 32, 24),
    ringGeometry: new THREE.TorusGeometry(LAYOUT.planetRadius * 1.45, 0.03, 8, 64),
    haloTexture: null as THREE.Texture | null,
    planetTexture: null as THREE.Texture | null,
    nightLightsTexture: null as THREE.Texture | null
  }

  // 主星点光源（阶段 5 后用户反馈）：聚焦时强度接入 focusDim 压暗
  private starLight: THREE.PointLight | null = null
  private readonly loader = new THREE.TextureLoader()
  // 拖星球时从镜头过指针发一条射线，与拖拽平面求交
  private readonly raycaster = new THREE.Raycaster()
  private readonly ndc = new THREE.Vector2()
  private readonly tmpColor = new THREE.Color()
  private readonly tmpVector = new THREE.Vector3()
  private readonly tmpVector2 = new THREE.Vector3()
  private readonly tmpView = new THREE.Vector3()
  // 投影结果的落点：project 返回新对象之前先写在这里
  private readonly projected = { x: 0, y: 0, depth: 0, radius: 0 }
  // 锁定星球瞄准框的投影落点（lockedPlanetScreenPoint）：每帧复用，不新分配
  private readonly tmpScreen = { x: 0, y: 0, depth: 0, radius: 0 }
  // 标注帧（updateLabels）每帧用的缓冲，每帧清空复用、不在每帧里新分配对象：
  // 交给图层的帧与障碍（圆 + HUD 面板矩形），投影用的点、结果与视口，以及逐个复用的帧 / 障碍圆对象
  private readonly labelFrames: LabelFrame[] = []
  private readonly labelObstacles: LabelObstacle[] = []
  private readonly labelFramePool: LabelFrame[] = []
  private readonly labelObstaclePool: Obstacle[] = []
  // 盖在标注上面的 HUD 面板（画布坐标）：setLabelBlocks 拷进 labelBlocks，矩形对象在 labelBlockPool 里逐个复用
  private readonly labelBlocks: RectObstacle[] = []
  private readonly labelBlockPool: RectObstacle[] = []
  private readonly labelPoint = new THREE.Vector3()
  private readonly labelScreen = { x: 0, y: 0, depth: 0, radius: 0 }
  private readonly labelViewport = { width: 1, height: 1 }
  // 星团组的局部 Y 轴：轨道环与星球所在的局部 XZ 平面的法向
  private readonly localUp = new THREE.Vector3(0, 1, 0)
  // 原点：主星所在，也是每条航线的起点
  private readonly origin = new THREE.Vector3(0, 0, 0)

  private readonly planets = new Map<number, PlanetNode>()
  private readonly clusters = new Map<number, ClusterNode>()
  // 进行中的星球拖拽（编辑模式）：被拖的星球与它的拖拽平面；没在拖时为 null
  private planetDrag: { node: PlanetNode; plane: THREE.Plane } | null = null
  private disposables: Disposable[] = []
  // 主星的球体与光晕的材质：每次重建数据时换新的（旧的随 disposables 释放），没建过数据时为 null
  private homeStarMaterial: THREE.MeshBasicMaterial | null = null
  private homeStarHaloMaterial: THREE.SpriteMaterial | null = null
  private readonly homeStarColor = new THREE.Color(RENDER.homeStarColor)
  // 聚焦时主星的调光程度：0 = 原样，1 = 调足（球体颜色与光晕不透明度都乘 RENDER.homeStarFocusScale）。
  // 只存这一个量，两个属性按它一起算，不会各走各的；每帧向目标平滑逼近
  private focusDim = 0
  // 页面隐藏时暂停渲染：update 一进来就返回，场景时钟也停住
  private paused = false
  // 已经渲染的帧数与上一帧渲染的耗时（毫秒）：debugState 报出来
  private frames = 0
  private frameMs = 0

  // 画布尺寸（CSS 像素）：屏幕坐标与宽高比都以它为准
  private width = 1
  private height = 1
  // 场景自己的时钟（秒）：呼吸、闪烁等周期动画用它
  private time = 0
  // 全图包围球半径（以星图中心为球心）
  private mapRadius = LAYOUT.mapMinRadius
  private editMode = false
  private dropClusterId: number | null = null
  private hover: Pick = null
  // 搜索高亮集（setSearchHighlight 记下）：其中的星球的名字强制显示，见 updateLabels
  private readonly searchHighlight = new Set<number>()
  // 快速定位的锁定对（setLockedPlanet 记下）：锁定的星球 id 与它所在的星团 id，两者成对出现或成对为 null。
  // 它驱动三件事：该星球的公转冻结（update 里与悬停取或）、镜头目标点的每帧跟随（lockedPlanetTarget）、
  // 瞄准框的每帧跟随（updateReticle）。星球 id 悬空（重建后星球没了）时 setLockedPlanet 的安全网会把它整对清掉
  private lockedPlanetId: number | null = null
  private lockedClusterId: number | null = null
  private disposed = false

  constructor(canvas: HTMLCanvasElement) {
    // antialias 不开：画面先画进后期处理那个带多重采样的渲染目标再输出到屏幕（见 effects.ts），
    // 渲染器自己的 antialias 用不上，开着只多占一份多重采样的帧缓冲
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.setClearColor(RENDER.clearColor, 1)

    this.world.fog = new THREE.FogExp2(RENDER.clearColor, RENDER.fogDensity)

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, CAMERA.far)

    // 主星照亮星球：光从星图中心来，星球朝着星图中心的一面亮、背面是夜面；环境光让夜面不至于纯黑。
    // 点光源不随距离衰减（decay = 0）：three r155 之后点光源的强度是物理单位，默认按距离的平方衰减——
    // 星图的尺度是几十上百个单位，那样星球几乎照不亮，远近星团还悬殊
    this.world.add(new THREE.AmbientLight(RENDER.ambientColor, RENDER.ambientIntensity))
    // 点光源存引用：聚焦时把光强也压暗（用户反馈：聚焦后星球还是亮——漫反射材质
    // 即使压黑，standard 材质在高光/环境反射下仍有可见度，光源强度才是总开关）
    this.starLight = new THREE.PointLight(RENDER.homeStarColor, RENDER.starLightIntensity, 0, 0)
    this.world.add(this.starLight)

    this.shared.haloTexture = createHaloTexture()
    this.shared.planetTexture = createPlanetTexture()
    this.shared.nightLightsTexture = createNightLightsTexture()

    // 背景与航线微粒直接挂在场景上（不随数据重建）：背景见 background.ts，微粒见 routeParticles.ts
    this.background = createBackground(this.world)
    this.world.add(this.routeParticles.points)

    // 后期处理（辉光）：此刻画布还没有尺寸，resize 会把真正的尺寸与像素比同步过来
    this.post = createPostProcessing(this.renderer, this.world, this.camera, this.width, this.height)

    this.world.add(this.rootGroup)
  }

  resize(width: number, height: number): void {
    this.width = width || 1
    this.height = height || 1
    // 像素比每次重设：窗口挪到像素比不同的屏幕上时 devicePixelRatio 会变。后期处理跟着同步：
    // 尺寸按 CSS 像素传，像素比变了它先 setPixelRatio 再 setSize（见 effects.ts）
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.setSize(this.width, this.height, false)
    this.post.setSize(this.width, this.height)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
    // 全景距离跟着宽高比变，镜头够得到的距离也跟着变：背景的尺度与远裁剪面要重算
    this.fitBackground()
  }

  /**
   * 整体重建（先释放旧对象）：主星在原点，每个分类一个星团摆进三维星图（越热的离主星越近），
   * 每个显示着的星团一条航线连到主星。
   * 星球的状态按 id 续上（公转相位、浮动、淡化程度、两个光环的不透明度）：改名、增删、隐藏分类都会走到这里，
   * 星球不会整团跳回起始角或闪一下。
   */
  setData(data: SceneData): void {
    // 旧节点随 clearObjects 就没了，所以在这之前按 id 记下它们的状态。
    // 公转相位按星团分开记（规则见 core/clusterOrbits.ts 的 carryOrbitPhase）；其余三样跟着星球走
    const orbitsByCluster = new Map<number, OrbitHistory[]>()
    const states = new Map<number, PlanetState>()
    for (const node of this.planets.values()) {
      const orbit: OrbitHistory = { id: node.id, ring: node.ring, slotAngle: node.slotAngle, orbitAngle: node.orbitAngle }
      const orbits = orbitsByCluster.get(node.clusterId)
      if (orbits) orbits.push(orbit)
      else orbitsByCluster.set(node.clusterId, [orbit])
      states.set(node.id, { phase: node.phase, bobTime: node.bobTime, dim: node.dim })
    }

    this.clearObjects()

    // 搜索筛选的状态不跨重建续：重建之后 GalaxyView 会立刻重新调 setDimmed / setSearchHighlight
    //（见 Task 6 的接线），这里把高亮集清空——新节点重新起步，等调用方重设，
    // 不然旧集里的 id 对不上新节点，筛选状态会静默丢失或错乱。
    // 星团级幽灵化（ghost / ghostLevel）随旧节点一起释放，新建的星团初值即「原样」
    this.searchHighlight.clear()

    // 锁定对随旧节点一起作废：旧 id 指向的星球已经不在了，留着的话每帧跟随、公转冻结与瞄准框
    // 会查一个悬空 id。锁定期间的数据改动（Task 6 的调用方监听 store）会紧接着重设锁定对，
    // 这里只负责不把旧 id 带进新场景
    this.lockedPlanetId = null
    this.lockedClusterId = null

    // 布局按全部分类算，隐藏的也占位——隐藏一个分类不会让其余星团挪动；主色只由分类 id 决定
    const layouts = data.categories.map(category => {
      const sites = data.websites
        .filter(site => site.categoryId === category.id)
        .sort((a, b) => b.sortOrder - a.sortOrder)
      return { category, sites, rings: packRings(sites.length), accent: accentForCategory(category.id) }
    })
    // 星团的半径与热度（各星球折算到现在的热度之和）由 core 的纯函数算，输出顺序与输入一致
    const specs = clusterSpecsFrom(
      layouts.map(layout => ({
        id: layout.category.id,
        sortOrder: layout.category.sortOrder,
        visible: layout.category.visible,
        sites: layout.sites
      })),
      data.now
    )
    const placements = layoutStarMap(specs).map((placement, index) => ({ ...placement, radius: specs[index].radius }))
    const flatById = flatPositions(placements)
    const placementById = new Map(placements.map(placement => [placement.id, placement] as const))
    // 航线的热度占比 = 该星团热度 ÷ 最热星团热度（全部分类里最热的那个，含隐藏的）；
    // 全都没有热度时（maxHeat 为 0）一律取 0
    const maxHeat = Math.max(0, ...specs.map(spec => spec.heat))

    this.createHomeStar()

    // 显示着的星团的航线微粒：下面建航线时收进来，循环之后一次性交给航线微粒
    const particleRoutes: RouteParticleRoute[] = []

    layouts.forEach((layout, index) => {
      // specs 与 layouts 一一对应（clusterSpecsFrom 保持输入顺序）
      const spec = specs[index]
      const placement = placementById.get(layout.category.id)
      // 一定找得到：落位就是按这些分类算出来的
      if (!placement) return
      const { category, accent } = layout
      const center = new THREE.Vector3(placement.position.x, placement.position.y, placement.position.z)
      // 平面落位（阶段 4）：方位角与水平距离保持、高度归零、平面内松弛推开
      // 一定找得到：flatById 就是按这份 placements 算的（与 placementById 同源）
      const flatPos = flatById.get(category.id) ?? placement.position
      const flatPosition = new THREE.Vector3(flatPos.x, flatPos.y, flatPos.z)
      // 航线细线的材质与基准不透明度（隐藏的分类没有航线，为 null）：下面建航线时赋值
      let routeLine: ClusterNode['routeLine']
      let routeGeometry: THREE.BufferGeometry | null = null

      const group = new THREE.Group()
      group.position.copy(center)
      // 轨道面垂直于航线：组里的轨道环和星球都在局部 XZ 平面上，把局部 Y 轴（它的法向）对到
      // 「主星 → 星团」的方向上，它们就自动落在这个轨道面上。方向接近 (0, -1, 0) 时最短弧不唯一，
      // setFromUnitVectors 会自己挑一条确定的旋转轴，这里不用另造正交基
      group.quaternion.setFromUnitVectors(
        this.localUp,
        this.tmpVector.set(placement.direction.x, placement.direction.y, placement.direction.z)
      )
      // 隐藏的分类只占位：整组留在原位，但不显示、不参与拾取、不计入包围球、不画航线
      group.visible = category.visible
      this.rootGroup.add(group)
      const axis = this.localUp.clone().applyQuaternion(group.quaternion)
      const inverseQuaternion = group.quaternion.clone().invert()

      // 星云
      const nebulaMaterial = new THREE.SpriteMaterial({
        map: this.shared.haloTexture,
        color: accent,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
      this.disposables.push(nebulaMaterial)
      const nebula = new THREE.Sprite(nebulaMaterial)
      nebula.scale.setScalar(spec.radius * 3.4)
      group.add(nebula)
      // 幽灵化每帧按「基准 × 缩放」重写不透明度，基准在这里记下
      const nebulaBaseOpacity = 0.2
      // 星团核心：半径随星球数变大。
      // 核心是发光体，不吃雾：全景距离上雾会吃掉一半亮度，冷色主色的核心永远过不了辉光门槛
      // （主星、航线微粒同理；星球、航线、光晕精灵照旧吃雾）
      const coreMaterial = new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: RENDER.coreEmissiveBase,
        roughness: 0.35,
        fog: false
      })
      this.disposables.push(coreMaterial)
      const core = new THREE.Mesh(this.shared.coreGeometry, coreMaterial)
      const baseCoreRadius = coreRadius(layout.sites.length)
      core.scale.setScalar(baseCoreRadius)
      group.add(core)

      const coreHaloMaterial = new THREE.SpriteMaterial({
        map: this.shared.haloTexture,
        color: accent,
        transparent: true,
        opacity: RENDER.coreHaloOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
      this.disposables.push(coreHaloMaterial)
      const coreHalo = new THREE.Sprite(coreHaloMaterial)
      coreHalo.scale.setScalar(7.5)
      group.add(coreHalo)
      // 星团名称不在这里画：由 DOM 标注图层显示（见 labelItems）
      // 轨道环：几何体是满展开时的半径，与星球所在的环共用 ringRadius；
      // 每帧按星团的展开程度缩放、按接近度调不透明度
      const orbits: ClusterNode['orbits'] = []
      layout.rings.forEach((_, ring) => {
        const baseRadius = ringRadius(ring, 1)
        const points: THREE.Vector3[] = []
        const segments = 96
        for (let i = 0; i < segments; i++) {
          const angle = (i / segments) * Math.PI * 2
          points.push(new THREE.Vector3(Math.cos(angle) * baseRadius, 0, Math.sin(angle) * baseRadius))
        }
        const orbitGeometry = new THREE.BufferGeometry().setFromPoints(points)
        // 初值对应「远离」；之后每帧重算
        const orbitMaterial = new THREE.LineBasicMaterial({
          color: accent,
          transparent: true,
          opacity: orbitLineOpacityFor(0)
        })
        this.disposables.push(orbitGeometry, orbitMaterial)
        const line = new THREE.LineLoop(orbitGeometry, orbitMaterial)
        orbits.push({ line, material: orbitMaterial })
        group.add(line)
      })

      // 星球：先按折算到现在的热度排名，再从内环往外分轨道——越热的星球在越靠内的环
      const ranked = rankPlanets(
        layout.sites.map(site => ({ id: site.id, heat: site.heat, heatAt: site.heatAt, sortOrder: site.sortOrder })),
        data.now
      )
      const siteById = new Map(layout.sites.map(site => [site.id, site]))
      // 公转相位跨重建保留：还在原来那个环里的带着自己的相位，换环的和新来的落在所在环的参考相位上
      const slots = assignOrbits(ranked.map(planet => planet.id))
      const orbitAngles = carryOrbitPhase(orbitsByCluster.get(category.id) ?? [], slots)
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i]
        const site = siteById.get(slot.id)
        // 一定找得到：轨道槽位就是按这些星球分的
        if (!site) continue
        const orbitSpeed = orbitSpeedFor(slot.ring)
        this.createPlanet(
          site,
          group,
          category.id,
          slot,
          orbitAngles[i],
          orbitSpeed,
          decayHeat(site.heat, site.heatAt, data.now),
          states.get(site.id)
        )
      }

      // 航线：主星到星团核心的一条细线，越热的星团越亮
      if (category.visible) {
        const routeGeometry = new THREE.BufferGeometry().setFromPoints([this.origin, center])
        const share = heatShare(spec.heat, maxHeat)
        const routeBaseOpacity = RENDER.routeBaseOpacity + RENDER.routeHeatOpacity * share
        const routeMaterial = new THREE.LineBasicMaterial({
          color: accent,
          transparent: true,
          opacity: routeBaseOpacity
        })
        // 航线上的微粒：从主星流向星团，速度与亮度随热度占比升高
        particleRoutes.push({ id: category.id, to: center, heatShare: share, color: accent })
        this.disposables.push(routeGeometry, routeMaterial)
        this.rootGroup.add(new THREE.Line(routeGeometry, routeMaterial))
        // 幽灵化每帧按「基准 × 缩放」重写不透明度，基准在这里记下
        routeLine = { material: routeMaterial, baseOpacity: routeBaseOpacity }
      } else {
        routeLine = null
      }

      this.clusters.set(category.id, {
        id: category.id,
        name: category.name,
        group,
        core,
        coreMaterial,
        coreRadius: baseCoreRadius,
        center,
        axis,
        inverseQuaternion,
        radius: spec.radius,
        orbitRadius: layout.rings.length === 0 ? 0 : ringRadius(layout.rings.length - 1, 1),
        planetCount: layout.sites.length,
        heat: spec.heat,
        labelKey: labelKey('cluster', category.id),
        rank: placement.rank,
        accent,
        // 初值对应「远离」；之后每帧重算
        proximity: 0,
        timeScale: timeScaleFor(0),
        spread: spreadFor(0),
        orbits,
        // 幽灵化初值对应「原样」；之后每帧向 setDimmed 设的目标平滑逼近
        ghost: false,
        ghostLevel: 0,
        focusDim: 0,
        focusScaleFactor: 1,
        coreHalo,
        nebula,
        nebulaBaseOpacity,
        routeLine,
        routeGeometry,
        migration: null,
        solidPosition: center.clone(),
        flatPosition,
        flatMorph: null,
        // 打开页面时按立体形态（§5.13 三种状态表：立体星图是打开页面时的形态）
        currentFlatness: 0
      })
    })

    // 航线微粒跟着航线一起重建：隐藏的分类不画航线，也就没有微粒
    this.routeParticles.setRoutes(particleRoutes)

    // 包围球的球心固定在原点，半径取到最远的可见星团：保证全景里不会有星团被裁掉
    let extent = 0
    for (const cluster of this.shownClusters()) {
      extent = Math.max(extent, cluster.center.length() + cluster.radius)
    }
    // 星图很小时退到包围球半径的下限：没有星团时镜头也要退到能看见一颗大小适中的主星
    this.mapRadius = Math.max(extent, LAYOUT.mapMinRadius)
    // 星图变大了，镜头能退得更远：背景按比例放大，最近的一层星空仍在镜头够不着的地方
    this.fitBackground()
  }

  /** 更新连接状态（只改状态，不重建对象） */
  setStatuses(statuses: Array<{ id: number; status: ConnectionStatus }>): void {
    for (const { id, status } of statuses) {
      const node = this.planets.get(id)
      if (node) node.status = status
    }
  }

  /**
   * 搜索淡化与星团幽灵化（GalaxyView 在 searchQuery 变化与重建之后调用）。
   * keepIds 为 null 时不淡化；否则只有其中的星球保持亮度，其余降到 GHOST.planetOpacity。
   * ghostClusterIds 为空 / 缺省时所有星团保持原样（行为与只淡化星球时完全一致）；
   * 给了时这些星团的核心自发光、核心光晕、轨道线、星云、航线细线与航线微粒按 GHOST.planetOpacity 缩放
   * （每帧向目标平滑逼近、只改透明度，不改几何与拾取，见 update），非 ghost 星团不受影响。
   * 星球的淡化仍走 dimTarget：keep 集是「星球 id ∪ 星团行 id」，ghost 星团里 keep 集为空即全部星球都暗。
   * 重建（setData）会把 ghost 与 searchHighlight 一并清空，由调用方随后重设这两组状态。
   */
  setDimmed(keepIds: ReadonlySet<number> | null, ghostClusterIds?: ReadonlySet<number> | null): void {
    for (const node of this.planets.values()) {
      node.dimTarget = keepIds === null || keepIds.has(node.id) ? 1 : GHOST.planetOpacity
    }
    for (const cluster of this.clusters.values()) {
      cluster.ghost = ghostClusterIds != null && ghostClusterIds.has(cluster.id)
    }
  }

  /**
   * 搜索高亮集（GalaxyView 在 searchQuery 变化与重建之后调用）：其中的星球即使被淡化、
   * 即使所在星团还没被镜头接近，名字也强制显示（见 updateLabels）。
   * 重建（setData）会把 ghost 与 searchHighlight 一并清空，由调用方随后重设这两组状态。
   */
  setSearchHighlight(planetIds: ReadonlySet<number> | null): void {
    this.searchHighlight.clear()
    if (planetIds) {
      for (const id of planetIds) {
        this.searchHighlight.add(id)
      }
    }
  }

  setEditMode(on: boolean): void {
    this.editMode = on
  }

  /** 挂上 DOM 标注图层，返回它（之后从只读属性 labels 取）；dispose 时一并释放 */
  attachLabels(container: HTMLElement): LabelLayer {
    this.labelLayer?.dispose()
    this.labelLayer = new LabelLayer(container)
    return this.labelLayer
  }

  /** DOM 标注图层：attachLabels 之后才有值 */
  get labels(): LabelLayer | null {
    return this.labelLayer
  }

  /** 挂上 DOM 瞄准框图层（同 attachLabels 的模式）；dispose 时一并摘除 */
  attachReticle(container: HTMLElement): Reticle {
    this.reticleLayer?.dispose()
    this.reticleLayer = createReticle(container)
    return this.reticleLayer
  }

  /** 搜索脉冲图层（阶段 5）：挂载与摘除同瞄准框 */
  attachReticlePulse(container: HTMLElement): ReticlePulse {
    this.pulseLayer?.dispose()
    this.pulseLayer = createReticlePulse(container)
    return this.pulseLayer
  }

  /** 搜索脉冲的触发入口（GalaxyView 在搜索开始 / 定位时调）：坐标是画布 CSS 像素 */
  pulseAt(x: number, y: number, color?: string): void {
    this.pulseLayer?.pulseAt(x, y, color)
  }

  /** DOM 瞄准框图层：attachReticle 之后才有值；没挂时锁定跟随也不画 */
  get reticle(): Reticle | null {
    return this.reticleLayer
  }

  /**
   * 图层里该有哪些标注（setData 之后有效）：显示着的星团各一条（名称、星球数、主色），
   * 它们里面的星球各一条，紧跟在它的星团后面。隐藏的分类不占位。
   */
  labelItems(): LabelItem[] {
    // 按星团分好的星球标注：遍历一次星球节点，免得每个星团都把全部星球筛一遍
    const planetItems = new Map<number, LabelItem[]>()
    for (const node of this.shownPlanets()) {
      const item: LabelItem = { key: node.labelKey, kind: 'planet', text: node.name }
      const siblings = planetItems.get(node.clusterId)
      if (siblings) siblings.push(item)
      else planetItems.set(node.clusterId, [item])
    }

    const items: LabelItem[] = []
    for (const cluster of this.shownClusters()) {
      items.push({
        key: cluster.labelKey,
        kind: 'cluster',
        text: cluster.name,
        detail: String(cluster.planetCount),
        accent: cluster.accent
      })
      // 一定找得到：显示着的星团要么没有星球（空数组），要么上一步已经分好了它的星球
      items.push(...(planetItems.get(cluster.id) ?? []))
    }
    return items
  }

  /**
   * 聚焦标牌的数据：某个星团的名称、星球数与各连接状态的数量（只列非零的，按状态的声明顺序）。
   * 星团不在场景里、或者被隐藏时返回 null。
   */
  clusterSummary(categoryId: number): ClusterSummary | null {
    const cluster = this.clusters.get(categoryId)
    if (!cluster || !cluster.group.visible) return null

    const counts = new Map<ConnectionStatus, number>()
    for (const node of this.planets.values()) {
      if (node.clusterId !== categoryId) continue
      counts.set(node.status, (counts.get(node.status) ?? 0) + 1)
    }
    const statusCounts: ClusterSummary['statusCounts'] = []
    for (const status of Object.values(ConnectionStatus)) {
      const count = counts.get(status)
      if (count) statusCounts.push({ status, count })
    }
    return { name: cluster.name, planetCount: cluster.planetCount, statusCounts }
  }

  /**
   * 记下聚焦状态（GalaxyView 在重建之后、聚焦状态变化时调用）：聚焦中不排星团标注，见 updateLabels；
   * 主星也随之调光，见 update。
   */
  setFocus(categoryId: number | null): void {
    this.focusedCategoryId = categoryId
  }

  /**
   * 摊平程度的目标（阶段 4，§5.13）：0 = 立体、1 = 平面。目标变化时开一个 1.2 秒的
   * easeInOutCubic 变形动画（与迁移同一套）；目标与当前一致（含缓冲带内反复调用）时什么都不做。
   * 「缩放驱动的形态判定」在 GalaxyView（读 zoomRatio 与开关），场景只吃目标值。
   */
  setFlatnessTarget(target: number): void {
    for (const cluster of this.clusters.values()) {
      if (cluster.currentFlatness === target) continue
      cluster.flatMorph = {
        fromFlatness: cluster.currentFlatness,
        toFlatness: target,
        elapsed: 0
      }
    }
  }

  /** 全体星团当前的摊平程度（GalaxyView 读它决定聚焦视角是否俯视） */
  get flatness(): number {
    let sum = 0
    let count = 0
    for (const cluster of this.clusters.values()) {
      sum += cluster.currentFlatness
      count++
    }
    return count === 0 ? 0 : sum / count
  }

  /**
   * 记下快速定位的锁定对（GalaxyView 经 store 监听调用，Task 6 接线）：星球与它的星团成对出现或成对为 null。
   * 星球此刻不在场景里（id 悬空——刚被删除，或重建后还没重设）时整对置 null：锁定对不许悬空，
   * 否则每帧跟随与瞄准框会拿着旧 id 去查一个不存在的节点。null 则直接清掉锁定。
   * 星团 id 由调用方一并给出（store 的锁定对里带着），这里只在星球存在时记下，不做其他事。
   */
  setLockedPlanet(planetId: number | null, clusterId: number | null): void {
    if (planetId === null || clusterId === null || !this.planets.has(planetId)) {
      this.lockedPlanetId = null
      this.lockedClusterId = null
      return
    }
    this.lockedPlanetId = planetId
    this.lockedClusterId = clusterId
  }

  /**
   * 定位视角（快速定位锁定的镜头落点）：以该星球所在星团的 focusView 为基底，
   * 目标点从星团中心向星球此刻的世界坐标（含公转相位）偏移 CAMERA.lockedTargetOffset——
   * 星球留在画面里、星团还能看到。方位角、极角与距离沿用聚焦视角：镜头到星团的取景不变，只有目标点挪。
   * 星球不在场景里（id 悬空）时退回全景——调用方（Task 6）拿到的状态仍可用，不抛错。
   */
  focusPlanetView(planetId: number): CameraState {
    const node = this.planets.get(planetId)
    const cluster = node ? this.clusters.get(node.clusterId) : undefined
    if (!node || !cluster) return this.focusView(null).state

    // 星球此刻的世界坐标：星球组挂在星团组下，getWorldPosition 含星团组的旋转与平移（公转相位已落进局部坐标）
    node.group.getWorldPosition(this.tmpVector)
    const base = this.focusView(cluster.id).state
    const k = CAMERA.lockedTargetOffset
    return {
      target: vec3(
        cluster.center.x + (this.tmpVector.x - cluster.center.x) * k,
        cluster.center.y + (this.tmpVector.y - cluster.center.y) * k,
        cluster.center.z + (this.tmpVector.z - cluster.center.z) * k
      ),
      azimuth: base.azimuth,
      polar: base.polar,
      distance: base.distance
    }
  }

  /**
   * 锁定星球此刻的镜头目标点（世界坐标，GalaxyView 每帧拿去 rig.retarget）：星团中心向星球偏移
   * CAMERA.lockedTargetOffset——focusPlanetView 落点与每帧跟随用的是同一个公式，镜头落定后星球
   * 继续公转（镜头目标点也跟着它走，聚焦距离不变）。星球到镜头背后、或锁定对悬空（星球没了、
   * 星团没了）时返回 null：GalaxyView 那一帧不改目标点，镜头停在原地等下一帧。
   */
  lockedPlanetTarget(): Vec3 | null {
    // 锁定对成对出现或成对为 null：两个 id 都在才算锁定
    if (this.lockedPlanetId === null || this.lockedClusterId === null) return null
    const node = this.planets.get(this.lockedPlanetId)
    if (!node) return null
    // 星团按星球自己的 clusterId 取：focusPlanetView 用「该星球所在星团」，每帧跟随与它是同一个口径
    const cluster = this.clusters.get(node.clusterId)
    if (!cluster) return null
    node.group.getWorldPosition(this.tmpVector2)
    const k = CAMERA.lockedTargetOffset
    return vec3(
      cluster.center.x + (this.tmpVector2.x - cluster.center.x) * k,
      cluster.center.y + (this.tmpVector2.y - cluster.center.y) * k,
      cluster.center.z + (this.tmpVector2.z - cluster.center.z) * k
    )
  }

  /**
   * 锁定星球在屏幕上的位置与渲染半径（瞄准框的每帧数据，CSS 像素与画布同原点）。
   * radius 是星球组缩放后的屏幕半径（与 screenPoints 同一算法），Reticle 的分布半径公式直接吃它。
   * 没有锁定、星球不在场景里（悬空 id）、或者在镜头背后（projectTo 返回 false）时返回 null：
   * 星球在镜头背后时瞄准框停在原地不动，不跟着镜像位置跑。
   */
  lockedPlanetScreenPoint(): { x: number; y: number; radius: number } | null {
    const node = this.lockedPlanetId === null ? undefined : this.planets.get(this.lockedPlanetId)
    if (!node) return null
    this.syncCamera()
    if (!this.projectTo(node.group.getWorldPosition(this.tmpVector), LAYOUT.planetRadius * node.group.scale.x, this.tmpScreen)) {
      return null
    }
    return { x: this.tmpScreen.x, y: this.tmpScreen.y, radius: this.tmpScreen.radius }
  }

  /**
   * 暂停 / 恢复渲染（页面隐藏 / 再次可见时 GalaxyView 调）：暂停期间 update 什么都不做——不出帧、
   * 场景时钟不推进、不算标注帧。镜头状态机在 GalaxyView 里照常推进，不受影响。
   */
  renderPaused(paused: boolean): void {
    this.paused = paused
  }

  /**
   * 记下盖在标注上面的 HUD 面板（画布坐标）：它们是标注的障碍，排标注时要让开。
   * GalaxyView 在面板显示 / 隐藏 / 移动之后量好交进来；矩形拷进实例字段里复用的对象，入参之后可以随便用。
   */
  setLabelBlocks(rects: ReadonlyArray<RectObstacle>): void {
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i]
      const block = this.labelBlockPool[i] ?? (this.labelBlockPool[i] = { left: 0, top: 0, right: 0, bottom: 0 })
      block.left = rect.left
      block.top = rect.top
      block.right = rect.right
      block.bottom = rect.bottom
      this.labelBlocks[i] = block
    }
    this.labelBlocks.length = rects.length
  }

  /** 每帧更新对象并渲染；hover 是当前悬停的目标。renderPaused(true) 期间什么都不做 */
  update(dt: number, hover: Pick): void {
    // 暂停渲染（页面隐藏）：不做每帧更新、不出帧。场景时钟也停住，恢复之后周期动画从停下的地方继续
    if (this.paused) return
    this.hover = hover
    this.time += dt
    const time = this.time

    this.background.update(time)
    this.routeParticles.update(time)

    // 聚焦时主星调光：聚焦的星团背后正对着主星，加了辉光后它的光晕会压过星球和标注。
    // 球体颜色与光晕不透明度按同一个调光程度算，不会各走各的；还没建过数据（没有主星）时跳过
    this.focusDim = smoothToward(this.focusDim, this.focusedCategoryId === null ? 0 : 1, dt, RENDER.homeStarFocusSeconds)
    if (this.homeStarMaterial && this.homeStarHaloMaterial) {
      const scale = 1 - (1 - RENDER.homeStarFocusScale) * this.focusDim
      this.homeStarMaterial.color.copy(this.homeStarColor).multiplyScalar(scale)
      this.homeStarHaloMaterial.opacity = RENDER.homeStarHaloOpacity * scale
    }
    // 点光源强度跟着聚焦调光压（用户反馈：星球还亮——漫反射已压黑但高光与环境反射
    // 仍可见；光源强度是总开关）。聚焦时压到 0，非聚焦恢复
    if (this.starLight) {
      // 聚焦时光强减半（用户 2026-12-14）：星球剪影靠材质压黑保证（emissive/color 已 ×0），
      // 光源只减半以保住非聚焦星团的基础照明
      this.starLight.intensity = RENDER.starLightIntensity * (1 - 0.5 * this.focusDim)
    }
    // 辉光强度聚焦时压到面板值（RENDER.focusBloomStrength，亮度面板的「聚焦辉光」滑杆；
    // 出厂默认 0.1）。随 focusDim 从非聚焦基准平滑滑到面板值——bloom 是全屏后期，
    // 材质压黑拦不住它对残余高亮像素（主星、核心、图标）的二次放大，强度才是它的总开关
    this.post.setBloomStrength(
      RENDER.bloomStrength + (RENDER.focusBloomStrength - RENDER.bloomStrength) * this.focusDim
    )

    const aspect = this.width / this.height

    // 星团：核心呼吸 + 拖拽目标高亮 + 时间膨胀 + 搜索幽灵化
    for (const cluster of this.clusters.values()) {
      const isDropTarget = this.dropClusterId === cluster.id
      // 基准半径随星球数变大；拖拽落点在它上面再放大
      const targetScale = cluster.coreRadius * (isDropTarget ? RENDER.coreDropScale : 1)
      const current = cluster.core.scale.x
      cluster.core.scale.setScalar(current + (targetScale - current) * 0.15)

      // 时间膨胀：镜头越靠近，这个星团的时间越慢、环越展开、轨道线越清晰。
      // 接近度每个星团每帧只在这里算一次，星球与轨道环都读存下来的值
      const proximity = proximityForView(this.camera.position.distanceTo(cluster.center), cluster.radius, aspect)
      // 悬停在这个星团上（没悬停到具体星球）时，整个星团再放慢一档
      const hovered = this.hover?.kind === 'cluster' && this.hover.id === cluster.id
      cluster.proximity = proximity

      // 搜索幽灵化：ghost 星团的核心自发光、核心光晕、轨道线、星云、航线细线与航线微粒
      // 按 clusterGhostScale 缩放（只改透明度，不改几何与拾取）。ghostLevel 的平滑系数与
      // 星球淡化是同一个 0.12，两样一起渐暗渐亮；接近度本来逐帧算，幽灵缩放跟着它一起
      // 每帧重写这些量，不用额外的过渡状态
      // 星团迁移（阶段 3）：位置沿「旧 → 新」直线插值，center 同步（proximity/标注/拾取都读它）；
      // 轨道面朝向不变（axis 跟着「原点 → 位置」方向重算——迁移只挪距离不换方向？不对：
      // 位置变了方向就变了。axis 是轨道面法向 =「主星 → 星团」方向，必须跟着位置重算，
      // 星团组的位置移动只改 group.position；组内的轨道面姿态由 group.quaternion 决定，
      // 方向变了姿态也得跟着转，否则轨道面还停在旧朝向。这里重算 quaternion 与 axis
      if (cluster.migration) {
        const m = cluster.migration
        m.elapsed += dt
        const t = Math.min(m.elapsed / MIGRATION.animateSeconds, 1)
        const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        const pos = cluster.group.position
        pos.lerpVectors(m.fromPosition, m.toPosition, k)
        cluster.center.copy(pos)
        // solidPosition 同步（摊平块拿它当「立体口径」的插值起点）：注释说它是
        // 「迁移完成后的世界坐标」，迁移进行中也要跟着走，否则迁移 + 摊平同时发生时
        // 摊平的插值起点是旧位置
        cluster.solidPosition.copy(pos)
        if (pos.lengthSq() > 1e-12) {
          const dir = this.tmpVector.copy(pos).normalize()
          cluster.axis.copy(dir)
          cluster.group.quaternion.setFromUnitVectors(this.localUp, dir)
          cluster.inverseQuaternion.copy(cluster.group.quaternion).invert()
        }
        // 航线细线端点跟随（第二个顶点）
        if (cluster.routeGeometry) {
          const attr = cluster.routeGeometry.getAttribute('position') as THREE.BufferAttribute
          attr.setXYZ(1, pos.x, pos.y, pos.z)
          attr.needsUpdate = true
        }
        // 微粒终点跟随
        this.routeParticles.setRouteEndpoint(cluster.id, pos)
        if (t >= 1) cluster.migration = null
      }
      // 摊平变形（阶段 4）：位置在立体落位与平面落位之间线性插值、轨道面朝向在
      // 「立体 axis（航线方向）」与「(0,1,0)（轨道面朝上）」之间球面插值——
      // 星球、轨道环、图标、标注全挂在组下自动跟随。迁移改 solidPosition（数据空间的落位），
      // 摊平在 solidPosition 与 flatPosition 之间插值——两个动画同时发生时各自推进、天然合成
      if (cluster.flatMorph) {
        const fm = cluster.flatMorph
        fm.elapsed += dt
        const t = Math.min(fm.elapsed / FORM.morphSeconds, 1)
        const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        cluster.currentFlatness = fm.fromFlatness + (fm.toFlatness - fm.fromFlatness) * k
        if (t >= 1) {
          cluster.currentFlatness = fm.toFlatness
          cluster.flatMorph = null
        }
      }
      if (cluster.currentFlatness > 0) {
        const k = cluster.currentFlatness
        const pos = cluster.group.position
        // 位置：迁移插值后的组位置（立体口径）与平面落位之间插值。
        // 组位置此刻可能正被迁移推进（迁移块在上面已写过 pos）——把「立体口径」取为迁移后的 pos
        // 与 solidPosition 的当前值不一致时以 pos 为准（迁移是数据事实），flatness 只决定形态
        pos.lerpVectors(cluster.solidPosition, cluster.flatPosition, k)
        // center 同步（proximity / 标注 / 拾取读它）
        cluster.center.copy(pos)
        // 轨道面朝向：立体 axis ↔ (0,1,0)（轨道面朝上）球面插值。
        // 复用的四元数与轴：tmpVector 存插值出的「当前轴」
        const axisNow = this.tmpVector.copy(cluster.axis).multiplyScalar(1 - k).add(this.tmpVector2.set(0, 1, 0).multiplyScalar(k)).normalize()
        cluster.group.quaternion.setFromUnitVectors(this.localUp, axisNow)
        cluster.inverseQuaternion.copy(cluster.group.quaternion).invert()
        cluster.axis.copy(axisNow)
        // 航线细线端点与微粒终点跟随（位置每帧在变）
        if (cluster.routeGeometry) {
          const attr = cluster.routeGeometry.getAttribute('position') as THREE.BufferAttribute
          attr.setXYZ(1, pos.x, pos.y, pos.z)
          attr.needsUpdate = true
        }
        this.routeParticles.setRouteEndpoint(cluster.id, pos)
      }
      cluster.ghostLevel += ((cluster.ghost ? 1 : 0) - cluster.ghostLevel) * 0.12
      const ghostScale = clusterGhostScale(cluster)
      // 聚焦压暗（用户反馈）：聚焦中的星团里星球太亮看不清图标——朝 planetFocusScale 平滑
      const focusTarget = this.focusedCategoryId === cluster.id ? 1 : 0
      cluster.focusDim += (focusTarget - cluster.focusDim) * 0.12
      // 星球的亮度压暗系数：1 = 原样，planetFocusScale = 压足。存字段给星球循环读
      cluster.focusScaleFactor = 1 - (1 - RENDER.planetFocusScale) * cluster.focusDim

      // 核心的自发光：基准 + 呼吸，再按接近度调光。核心在全景里晕开，贴近之后是一块平的圆盘——
      // 不调暗的话聚焦画面正中是一团刺眼的亮光，压住旁边的星球和标注（与主星调光是同一个办法）。
      // 各星团按自己的接近度算，只有镜头贴近的那个暗下去；接近度跟着镜头走，本来就是平滑的，不用再平滑
      cluster.coreMaterial.emissiveIntensity =
        (RENDER.coreEmissiveBase + Math.sin(time * 1.6 + cluster.center.x) * RENDER.coreEmissivePulse) *
        (1 - (1 - RENDER.coreFocusScale) * proximity) *
        ghostScale
      // 核心光晕与星云：基准不透明度 × 幽灵缩放（基准在建组时记下，避免逐帧累乘）
      cluster.coreHalo.material.opacity = RENDER.coreHaloOpacity * ghostScale
      cluster.nebula.material.opacity = cluster.nebulaBaseOpacity * ghostScale
      // 航线细线：与航线微粒一起压暗；隐藏的分类没有航线，为 null
      if (cluster.routeLine) {
        cluster.routeLine.material.opacity = cluster.routeLine.baseOpacity * ghostScale
      }

      cluster.timeScale = timeScaleFor(proximity) * (hovered ? DILATION.hoverClusterTimeScale : 1)
      cluster.spread = spreadFor(proximity)

      // 彗尾的配套（阶段 5，§5.9-6）：聚焦这个星团时整圈轨道线保留极淡不透明度——
      // 星球拖着光尾走，没有整圈的线就看不出「轨道」了（可读性优先）
      const isFocused = this.focusedCategoryId === cluster.id
      const orbitOpacity = Math.max(orbitLineOpacityFor(proximity) * ghostScale, isFocused ? COMET.focusedOrbitOpacity : 0)
      for (const orbit of cluster.orbits) {
        orbit.line.scale.set(cluster.spread, 1, cluster.spread)
        orbit.material.opacity = orbitOpacity
        // 远离时轨道线的不透明度是 0（非聚焦），看不见的线不画
        orbit.line.visible = orbitOpacity > 0
      }

      // 航线微粒：亮度乘上所在星团的幽灵缩放（速度不变——筛选只改透明度，不改轨道运动）
      this.routeParticles.setRouteBrightness(cluster.id, ghostScale)
    }

    // 星球
    for (const node of this.planets.values()) {
      // 星球总是随它所在的星团一起建出来的，这里取不到只是类型上的可能
      const cluster = this.clusters.get(node.clusterId)
      if (!cluster) continue
      const visual = statusVisual(node.status)

      // 悬停锁定与快速定位的锁定取或：两者任一命中，这颗星球平滑降到停住；
      // 指针移开、锁定解除后平滑回到所在星团的流速（同一个 hoverScale 通道，目标都是 0）
      const locked =
        (this.hover?.kind === 'planet' && this.hover.id === node.id) || node.id === this.lockedPlanetId
      node.hoverScale = smoothToward(node.hoverScale, locked ? 0 : 1, dt, DILATION.hoverLockSeconds)

      // 迁移中的轨道半径与浮动量：轨道运动块与彗尾都要用（提出来一次计算）
      const migrationRadius = node.migration
        ? (() => {
            const m = node.migration!
            const t = Math.min(m.elapsed / MIGRATION.animateSeconds, 1)
            const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
            return m.fromRadius + (m.toRadius - m.fromRadius) * k
          })()
        : null

      // 轨道运动（拖拽中的星球暂停）：角度跟着星团的时间流速与悬停锁定推进，半径跟着展开程度缩放
      if (!node.dragging) {
        // 排名迁移（阶段 3）：基础角与角速度按 easeInOutCubic 从旧槽位插到新槽位，
        // 公转角相对槽位的 delta（orbitAngle − slotAngle）保持不变——星球带着自己的相位滑到新轨道。
        // 动画走完把环 / 槽位基础角 / 角速度落成目标值并清掉迁移；被拖拽的星球不推进迁移（拖完继续）
        if (node.migration) {
          const m = node.migration
          m.elapsed += dt
          const t = Math.min(m.elapsed / MIGRATION.animateSeconds, 1)
          const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
          // 基础角走最短弧（换环 / 换槽位的角差可能超过 π）
          const delta = Math.atan2(Math.sin(m.toSlotAngle - m.fromSlotAngle), Math.cos(m.toSlotAngle - m.fromSlotAngle))
          const newSlotAngle = m.fromSlotAngle + delta * k
          // 公转角跟着基础角平移同样的量：相对槽位的 delta 不变
          node.orbitAngle += newSlotAngle - node.slotAngle
          node.slotAngle = newSlotAngle
          node.orbitSpeed = m.fromSpeed + (m.toSpeed - m.fromSpeed) * k
          if (t >= 1) {
            // 到位：目标槽位的全部口径落成（carryOrbitPhase 之后的重建按这个 slotAngle 续相位）
            node.slotAngle = m.toSlotAngle
            node.orbitSpeed = m.toSpeed
            node.migration = null
          }
        }
        node.orbitAngle += node.orbitSpeed * cluster.timeScale * node.hoverScale * dt
        // 浮动跟着同一套时间流速走：时间膨胀让它变慢，被悬停锁住的星球完全静止
        node.bobTime += dt * cluster.timeScale * node.hoverScale
        const bob = visual.bob * Math.sin(node.bobTime * ORBIT.bobFrequency + node.phase)
        // 迁移中半径按同一进度插值（from/to 已含星团 spread）；不在迁移中按当前环算
        const radius = migrationRadius ?? ringRadius(node.ring, cluster.spread)
        node.group.position.set(Math.cos(node.orbitAngle) * radius, bob, Math.sin(node.orbitAngle) * radius)
      }

      // 自转
      node.mesh.rotation.y += visual.spin * dt

      // 彗尾（阶段 5）：点列沿「轨道运动反方向」排布（切向的符号由角速度决定）。
      // 位置相对星球本体（组局部坐标：星球在组原点），半径与 bob 由星球当前的轨道参数现算。
      // 透明度沿尾部衰减到 0（顶点色 × additive 混合）。拖拽中星球不动，彗尾贴着星球
      {
        const cometRadius = migrationRadius ?? ringRadius(node.ring, cluster.spread)
        const angleStep = node.orbitSpeed >= 0 ? -1 : 1
        const spacing = LAYOUT.planetRadius * COMET.tailSpacingFactor
        const positions = node.tail.positionAttribute
        const colors = node.tail.colorAttribute
        const headColor = this.tmpColor.copy(node.material.emissive)
        for (let i = 0; i < COMET.tailPoints; i++) {
          const back = (i + 1) * spacing
          const a = node.orbitAngle + angleStep * (back / Math.max(cometRadius, 0.001))
          const fade = 1 - i / COMET.tailPoints
          // 彗尾点的世界位置相对星球本体：组挂在星团组下，本体的局部原点是星球中心
          positions.setXYZ(
            i,
            Math.cos(a) * cometRadius - Math.cos(node.orbitAngle) * cometRadius,
            0,
            Math.sin(a) * cometRadius - Math.sin(node.orbitAngle) * cometRadius
          )
          colors.setXYZ(i, headColor.r * fade, headColor.g * fade, headColor.b * fade)
        }
        positions.needsUpdate = true
        colors.needsUpdate = true
        node.tail.points.visible = node.dim > 0.05
      }

      // 颜色与光晕过渡
      node.material.color.lerp(this.tmpColor.setHex(visual.color), 0.08)
      // 聚焦压暗（用户裁定：聚焦时星球亮度直接关闭）：漫反射色也乘压暗系数——
      // 点光源照上来也是黑的，星球整体成剪影，只有图标与标注可读
      if (cluster.focusScaleFactor < 1) {
        node.material.color.multiplyScalar(cluster.focusScaleFactor)
      }
      node.material.emissive.lerp(this.tmpColor.setHex(visual.emissive), 0.08)
      // 大气边缘光跟着同一个状态色过渡
      node.atmosphereMaterial.uniforms.color.value.copy(node.material.color)
      // 大气边缘光也按聚焦压暗（星球循环里漏了它——聚焦时边缘光环还亮着）
      node.atmosphereMaterial.uniforms.opacity.value = 1 * cluster.focusScaleFactor

      let emissiveTarget = visual.emissiveIntensity
      let scaleTarget = visual.scale
      if (node.status === ConnectionStatus.CHECKING) {
        // 检测中：呼吸闪烁
        emissiveTarget = 0.7 + Math.abs(Math.sin(time * 6 + node.phase)) * 0.9
        scaleTarget = visual.scale + Math.sin(time * 6 + node.phase) * 0.05
      } else if (
        node.status === ConnectionStatus.AVAILABLE ||
        node.status === ConnectionStatus.BACKUP_AVAILABLE
      ) {
        // 可连接：轻微呼吸，生机盎然
        emissiveTarget = visual.emissiveIntensity * (1 + Math.sin(time * 1.8 + node.phase) * 0.16)
      }
      node.material.emissiveIntensity += (emissiveTarget * cluster.focusScaleFactor - node.material.emissiveIntensity) * 0.1

      node.haloMaterial.color.lerp(this.tmpColor.setHex(visual.halo), 0.08)
      // 光晕同样按聚焦压暗（光晕叠在图标上，是「聚焦后看不清图标」的主因）
      const haloTarget = this.haloOpacityTarget(visual, node.dim) * cluster.focusScaleFactor
      node.haloMaterial.opacity += (haloTarget - node.haloMaterial.opacity) * 0.1

      // 搜索淡化
      node.dim += (node.dimTarget - node.dim) * 0.12
      const currentScale = node.group.scale.x
      const targetScale = this.planetScaleTarget(scaleTarget, node.dim)
      node.group.scale.setScalar(currentScale + (targetScale - currentScale) * 0.12)

      // 备用链接光环、编辑模式光环：向各自的目标不透明度逼近
      node.backupRingMaterial.opacity += (this.backupRingOpacity(node.status) - node.backupRingMaterial.opacity) * 0.1
      node.editRingMaterial.opacity += (this.editRingOpacity() - node.editRingMaterial.opacity) * 0.12

      // 检测扫描环
      if (node.status === ConnectionStatus.CHECKING) {
        node.scanRing.visible = true
        const progress = ((time * 1.2 + node.phase) % 1 + 1) % 1
        node.scanRing.scale.setScalar(1 + progress * 1.8)
        node.scanMaterial.opacity = (1 - progress) * 0.9
      } else if (node.scanRing.visible) {
        node.scanMaterial.opacity *= 0.85
        if (node.scanMaterial.opacity < 0.02) {
          node.scanRing.visible = false
        }
      }

      // 图标始终朝向镜头并略微前置，避免被球体遮挡。
      // 「星球指向镜头」是世界坐标里的方向，而图标精灵挂在星球组下、星球组又挂在星团组下，星团组带着
      // 「轨道面垂直于航线」的旋转：世界方向直接当局部偏移，转到世界里就不再指向镜头（聚焦多数星团时
      // 图标会落到球心平面后面被球体挡住）。所以先乘星团组旋转的逆，得到的局部偏移在世界里才正好指向镜头
      node.group.getWorldPosition(this.tmpVector)
      this.tmpVector2.copy(this.camera.position).sub(this.tmpVector).normalize()
      node.iconSprite.position
        .copy(this.tmpVector2)
        .applyQuaternion(cluster.inverseQuaternion)
        .multiplyScalar(LAYOUT.planetRadius * 1.05)
      // 图标：随接近度变淡（远处隐约可见），搜索淡化照旧叠加；聚焦星团时图标
      // 反向增强到全不透明——星球本体与光晕已按 planetFocusScale 压暗，图标要突出可读
      //（用户反馈：聚焦后星球太亮看不清图标——压星球、提图标双向一起做）
      const focusFactor = cluster.focusScaleFactor
      const iconOpacity = Math.min(1, (iconOpacityFor(cluster.proximity) * (0.35 + node.dim * 0.65)) / Math.max(focusFactor, 0.001))
      ;(node.iconSprite.material as THREE.SpriteMaterial).opacity =
        focusFactor < 1 ? Math.max(iconOpacity, 0.9) : iconOpacity

      // 夜面城市灯光（阶段 5，§5.9-8）：灯点半球转到「背离主星」的一侧——
      // 主星在原点，背离方向 = 星球世界位置的单位向量；把它换算进星团组的局部坐标系
      //（星球组的父级是星团组，星团组带旋转），方向要乘星团组旋转的逆。
      // 亮度按连接状态：可连接 = 基准 + 微闪烁；不可连接 = 死星（0）；未检测 / 检测中 = 弱光。
      // 搜索淡化 dim 叠乘。**只在可连接 / 待定状态可见**——死星没有光
      {
        node.group.getWorldPosition(this.tmpVector)
        const away = this.tmpVector2.copy(this.tmpVector).normalize()
        // 世界方向 → 星团组局部：乘组旋转的逆
        away.applyQuaternion(cluster.inverseQuaternion)
        node.nightLights.quaternion.setFromUnitVectors(this.localUp, away)
        let lightTarget: number
        if (node.status === ConnectionStatus.AVAILABLE || node.status === ConnectionStatus.BACKUP_AVAILABLE) {
          lightTarget = NIGHTLIGHTS.opacity * (1 + Math.sin(time * NIGHTLIGHTS.twinkleSpeed + node.phase) * 0.15)
        } else if (node.status === ConnectionStatus.UNAVAILABLE) {
          lightTarget = NIGHTLIGHTS.unlitOpacity
        } else {
          // UNTESTED / CHECKING：待定状态弱光
          lightTarget = NIGHTLIGHTS.pendingOpacity
        }
        const nightTarget = lightTarget * node.dim * cluster.focusScaleFactor
        node.nightLightsMaterial.opacity += (nightTarget - node.nightLightsMaterial.opacity) * 0.1
      }
    }

    // 跃迁光条（阶段 5，§5.9-10）：镜头速度 = 本帧位移 / dt（世界单位/秒），
    // 方向取位移的单位向量。速度与方向每帧算一次传给背景（背景里按阈值决定显隐与线长）
    {
      const moved = this.tmpVector.copy(this.camera.position).sub(this.lastCameraPosition)
      const speed = moved.length() / Math.max(dt, 1e-4)
      if (speed > 1e-3) {
        moved.divideScalar(moved.length() || 1)
        this.background.setWarp(speed, moved.x, moved.y, moved.z)
      } else {
        this.background.setWarp(0, 0, 0, 0)
      }
      this.lastCameraPosition.copy(this.camera.position)
    }

    // 经后期处理渲染（辉光 + 色调映射）；记下上一帧的耗时，frames 只在真正渲染之后才加一
    const renderStartedAt = performance.now()
    this.post.render()
    this.frameMs = performance.now() - renderStartedAt
    this.frames++
    this.updateReticle()
    this.updateLabels(dt)
  }

  /**
   * 瞄准框的每帧数据（挂了图层、且锁定了星球时才算）：投影锁定的星球世界坐标，
   * 屏幕坐标与屏幕半径交给 reticle.retarget。星球在镜头背后时（projectTo 返回 false）不调——
   * 那时的投影是镜像位置，瞄准框停在原地不动，星球转回镜头前方继续跟。
   * show / hide 由 GalaxyView 驱动（锁定建立时 show，setLockedPlanet(null) 时 hide），这里只管跟随。
   */
  private updateReticle(): void {
    const reticle = this.reticleLayer
    if (reticle === null || this.lockedPlanetId === null) return
    const point = this.lockedPlanetScreenPoint()
    if (point === null) return
    reticle.retarget(point.x, point.y, point.radius)
  }

  /**
   * 编辑模式：开始拖动一颗星球。拖拽平面过它当前的世界坐标、法向为镜头的朝向，
   * 之后由 dragPlanetTo 让它在这个平面上跟着指针走；公转就此暂停，endDrag 后回到公转位置。
   * 星球不在场景里时什么都不做。
   */
  beginPlanetDrag(id: number): void {
    const node = this.planets.get(id)
    if (!node) return
    this.syncCamera()
    // 平面在开始拖动这一刻定下，途中不再跟着镜头变：镜头还在平滑或飞行时，每次移动仍会把星球
    // 放到指针的射线上，它不会随镜头漂走
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      this.camera.getWorldDirection(new THREE.Vector3()),
      node.group.getWorldPosition(new THREE.Vector3())
    )
    node.dragging = true
    this.planetDrag = { node, plane }
  }

  /**
   * 编辑模式：把正在拖动的星球挪到指针上（指针以 NDC 给出）——从镜头过指针发一条射线，
   * 与拖拽平面求交，交点换算到它所在星团组的局部坐标（星球组是星团组的子节点）。
   * 返回星球是否被挪到了指针上：没在拖这颗星球、它已经不在场景里（拖拽途中重建过）、
   * 或者射线与平面没有交点时什么都不做，返回 false。
   */
  dragPlanetTo(id: number, ndcX: number, ndcY: number): boolean {
    if (!this.planetDrag) return false
    const { node, plane } = this.planetDrag
    // 认节点而不只认 id：重建之后同一个 id 可能对应一颗新的星球
    if (this.planets.get(id) !== node) return false

    this.syncCamera()
    this.raycaster.setFromCamera(this.ndc.set(ndcX, ndcY), this.camera)
    // 没有交点（射线与平面平行，或者交点在镜头背后）时星球保持原位
    const point = this.raycaster.ray.intersectPlane(plane, this.tmpVector)
    const home = this.clusters.get(node.clusterId)
    if (!point || !home) return false
    node.group.position.copy(home.group.worldToLocal(point))
    return true
  }

  /** 拖拽落点的高亮：目标星团的核心放大 */
  setDropTarget(clusterId: number | null): void {
    this.dropClusterId = clusterId
  }

  /** 结束拖拽：清掉高亮与拖拽平面，星球回到公转位置 */
  endDrag(): void {
    this.dropClusterId = null
    this.planetDrag = null
    for (const node of this.planets.values()) {
      node.dragging = false
    }
  }

  /**
   * 悬停星球在屏幕上的位置（CSS 像素）与当前文案；
   * 星球已不在场景里、或者在镜头背后时返回 null。
   */
  planetScreen(id: number): { x: number; y: number; name: string; status: ConnectionStatus } | null {
    const node = this.planets.get(id)
    if (!node) return null
    this.syncCamera()
    const point = this.project(node.group.getWorldPosition(new THREE.Vector3()), 0)
    if (!point) return null
    return { x: point.x, y: point.y, name: node.name, status: node.status }
  }

  /**
   * 星球与星团在屏幕上的位置（CSS 像素）、视图深度与渲染半径（像素）；星球另带它所在星团的 id。
   * 只返回镜头前方的目标：镜头背后的投影是镜像位置，进了拾取会点错。
   */
  screenPoints(): ScenePoints {
    this.syncCamera()
    const point = new THREE.Vector3()

    const planets: ScenePoints['planets'] = []
    for (const node of this.shownPlanets()) {
      node.group.getWorldPosition(point)
      const projected = this.project(point, LAYOUT.planetRadius * node.group.scale.x)
      // 命中半径的下限跟着所在星团的接近度走：全景下星球的命中圈不会盖住星团核心
      if (projected) {
        planets.push({
          id: node.id,
          clusterId: node.clusterId,
          minRadius: planetMinHitRadius(this.clusters.get(node.clusterId)?.proximity ?? 0),
          ...projected
        })
      }
    }

    // 聚焦时镜头从轨道面升起的仰角（与 focusView 一致）：下面轨道盘半径的封顶要用
    const tilt = THREE.MathUtils.degToRad(CAMERA.focusOffsetDeg)
    const clusters: ClusterScreen[] = []
    for (const cluster of this.shownClusters()) {
      cluster.core.getWorldPosition(point)
      const center = this.project(point, 0)
      // 核心在镜头背后：整个星团都不返回
      if (!center) continue

      // 轨道盘半径：核心到最外环上若干采样点的屏幕距离的最大值（落在镜头背后的采样点不算），
      // 镜头前方的采样点一个都没有时为 0，这时只剩核心可见轮廓的半径。
      // 再封顶到「聚焦这个星团时轨道盘在屏幕上的半径」：镜头贴近轨道面时，刚好在镜头前方的采样点
      // 会投影到画面外很远，不封顶的话整屏都算落在轨道盘里。聚焦时镜头只从轨道面上升起 focusOffsetDeg，
      // 各采样点的视图深度与核心的相差不到「盘半径 × sin θ」，封顶与真实的轨道盘半径相差不到 1 像素，
      // 不会削掉正常的轨道盘。
      // 封顶之后还要保证不小于核心可见轮廓的半径：镜头比聚焦距离更近时核心在屏幕上比封顶值还大，
      // 只按封顶算的话核心看得见的外圈点不下去；比聚焦距离远时轮廓小于封顶值，结果不变。
      // 轮廓按球面算，不用「半径 × 球心处的每单位像素数」：球面更靠近镜头，镜头离得越近两者差得越多
      let radius = 0
      for (let i = 0; i < PICKING.orbitSamplePoints; i++) {
        const angle = (i / PICKING.orbitSamplePoints) * Math.PI * 2
        cluster.group.localToWorld(
          point.set(Math.cos(angle) * cluster.orbitRadius, 0, Math.sin(angle) * cluster.orbitRadius)
        )
        const edge = this.project(point, 0)
        if (edge) radius = Math.max(radius, Math.hypot(edge.x - center.x, edge.y - center.y))
      }
      // 封顶按镜头升起的仰角 θ 算：盘在屏幕上压扁了 cos θ，近端一侧还比核心更靠近镜头
      // （深度 = 聚焦距离 − 盘半径 × sin θ）、在屏幕上更大。θ = 0 时就是镜头正对轨道面的旧公式
      radius = orbitDiscRadius(
        radius,
        cluster.orbitRadius *
          Math.cos(tilt) *
          this.pixelsPerUnit(this.focusDistance(cluster) - cluster.orbitRadius * Math.sin(tilt)),
        silhouetteRadius(cluster.coreRadius, center.depth, this.pixelsPerUnit(center.depth))
      )
      clusters.push({ id: cluster.id, x: center.x, y: center.y, depth: center.depth, radius })
    }

    return { planets, clusters }
  }

  /**
   * 聚焦某个星团时的镜头状态：目标点是星团核心，镜头停在星团外侧回望主星——方向取航线的方向，
   * 再朝上升起 CAMERA.focusOffsetDeg（聚焦时主星在星团正后方，加了辉光后它的光晕会压过星球和标注，
   * 镜头升起之后两者在屏幕上错开一些），极角收进镜头能到的范围；距离让星团占满视口较短一边的 focusFill。
   * categoryId 为 null、该星团不在场景里、或者它被隐藏时回全景，此时 clusterId 为 null。
   */
  focusView(categoryId: number | null): { state: CameraState; clusterId: number | null } {
    const cluster = categoryId === null ? undefined : this.clusters.get(categoryId)
    if (!cluster || !cluster.group.visible) {
      return { state: overviewStateFor(this.bounds()), clusterId: null }
    }

    // 这里按镜头能到的范围钳制；screenPoints 里轨道盘半径的封顶用的是没钳过的公式值（focusDistance 与升起的仰角）
    const distance = this.focusDistance(cluster)
    const maxDistance = this.overviewDistance() * CAMERA.maxDistanceFactor
    const { azimuth, polar } = sphericalFromDirection(
      offsetDirection(
        vec3(cluster.axis.x, cluster.axis.y, cluster.axis.z),
        THREE.MathUtils.degToRad(CAMERA.focusOffsetDeg)
      )
    )
    // 目标点与轴按「目标形态」取（用户反馈：点击星团时摊平和聚焦同时开始——镜头若按
    // 立体位置定位，星团滑到平面上后镜头就聚焦到了空位）：
    // - 摊平目标为 1（或已摊平过半）：目标点取平面落位，轴取 (0,1,0)，镜头俯视
    //   （§5.13：离水平面 60° → 极角 30°），方位角保持原值（平面里环绕方向不变）
    // - 否则（立体）：目标点取星团中心，轴取航线方向，极角沿聚焦视角
    const targetFlatness = cluster.flatMorph ? cluster.flatMorph.toFlatness : cluster.currentFlatness
    const flatAim = targetFlatness > 0.5 || (cluster.flatMorph === null && cluster.currentFlatness > 0.5)
    let statePolar = clampPolar(polar)
    let stateTarget = vec3(cluster.center.x, cluster.center.y, cluster.center.z)
    if (flatAim) {
      statePolar = clampPolar(THREE.MathUtils.degToRad(90 - FORM.focusElevationDeg))
      stateTarget = vec3(cluster.flatPosition.x, cluster.flatPosition.y, cluster.flatPosition.z)
    }
    return {
      state: {
        ...overviewStateFor(this.bounds()),
        target: stateTarget,
        azimuth,
        polar: statePolar,
        distance: Math.min(Math.max(distance, CAMERA.minDistance), maxDistance)
      },
      clusterId: cluster.id
    }
  }

  /** 全景距离：站在这里，全图包围球恰好占满较小的那个视场角，再留一圈 overviewPadding（公式见 core/framing.ts） */
  overviewDistance(): number {
    return overviewDistanceFor(this.mapRadius, THREE.MathUtils.degToRad(this.camera.fov), this.camera.aspect)
  }

  /** 镜头的活动范围：全景距离与全图包围球半径 */
  bounds(): CameraRigBounds {
    return { overviewDistance: this.overviewDistance(), mapRadius: this.mapRadius }
  }

  /**
   * 调试信息：镜头取自挂上来的镜头状态机（没挂时按全景视角报）。
   * 对象全部列出（包括镜头背后的），镜头背后的条目 behind 为 true、屏幕位置给 0。
   */
  debugState(): StarMapDebug {
    const points = this.screenPoints()
    const planetScreens = new Map(points.planets.map(point => [point.id, point]))
    const clusterScreens = new Map(points.clusters.map(point => [point.id, point]))
    // 镜头背后的对象不在 screenPoints() 里，屏幕位置按约定给 0
    const toScreen = (point: { x: number; y: number; radius: number } | undefined) =>
      point ? { x: point.x, y: point.y, radius: point.radius } : { x: 0, y: 0, radius: 0 }
    const point = new THREE.Vector3()

    const clusters: StarMapDebug['clusters'] = []
    for (const cluster of this.shownClusters()) {
      clusters.push({
        id: cluster.id,
        name: cluster.name,
        position: vec3(cluster.center.x, cluster.center.y, cluster.center.z),
        radius: cluster.radius,
        rank: cluster.rank,
        accent: cluster.accent,
        proximity: cluster.proximity,
        timeScale: cluster.timeScale,
        behind: this.viewDepth(cluster.core.getWorldPosition(point)) <= 0,
        screen: toScreen(clusterScreens.get(cluster.id))
      })
    }

    const planets: StarMapDebug['planets'] = []
    for (const node of this.shownPlanets()) {
      // shownPlanets 只产出显示着的星团里的星球，所在的星团一定取得到
      const cluster = this.clusters.get(node.clusterId)
      if (!cluster) continue
      node.group.getWorldPosition(point)
      planets.push({
        id: node.id,
        name: node.name,
        clusterId: node.clusterId,
        position: vec3(point.x, point.y, point.z),
        orbitRadius: ringRadius(node.ring, cluster.spread),
        timeScale: cluster.timeScale * node.hoverScale,
        behind: this.viewDepth(point) <= 0,
        screen: toScreen(planetScreens.get(node.id))
      })
    }

    const rig = this.rig
    return {
      camera: rig ? rig.current() : overviewStateFor(this.bounds()),
      zoomRatio: rig ? rig.zoomRatio() : 1,
      flying: rig ? rig.isFlying() : false,
      hover: this.hover,
      pixelRatio: this.renderer.getPixelRatio(),
      frames: this.frames,
      frameMs: this.frameMs,
      clusters,
      planets
    }
  }

  /** 释放场景占的全部资源；之后这个实例不能再渲染 */
  dispose(): void {
    this.clearObjects()
    this.shared.planetGeometry.dispose()
    this.shared.coreGeometry.dispose()
    this.shared.ringGeometry.dispose()
    this.shared.haloTexture?.dispose()
    this.shared.planetTexture?.dispose()
    this.background.dispose()
    this.routeParticles.dispose()
    this.post.dispose()
    this.renderer.dispose()
    this.world.clear()
    this.labelLayer?.dispose()
    this.labelLayer = null
    this.reticleLayer?.dispose()
    this.pulseLayer?.dispose()
    this.reticleLayer = null
    this.disposed = true
  }

  // ============ 内部 ============
  /** 主星：原点处的暖白色发光球加一圈小光晕；几何体用共享的单位球，半径靠缩放 */
  private createHomeStar(): void {
    // 不受灯光影响，自己发亮；也不受雾影响——全景距离有两百多，受雾的话主星会被雾色盖住将近一半，
    // 就不是「小而亮」的中心参照了（航线、星球、光晕精灵照旧受雾影响；星团核心与航线微粒同样不受雾，见 routeParticles.ts）
    const material = new THREE.MeshBasicMaterial({ color: RENDER.homeStarColor, fog: false })
    this.disposables.push(material)
    this.homeStarMaterial = material
    const star = new THREE.Mesh(this.shared.coreGeometry, material)
    star.scale.setScalar(LAYOUT.homeStarRadius)
    this.rootGroup.add(star)

    const haloMaterial = new THREE.SpriteMaterial({
      map: this.shared.haloTexture,
      color: RENDER.homeStarColor,
      transparent: true,
      opacity: RENDER.homeStarHaloOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    })
    this.disposables.push(haloMaterial)
    this.homeStarHaloMaterial = haloMaterial
    const halo = new THREE.Sprite(haloMaterial)
    halo.scale.setScalar(LAYOUT.homeStarRadius * RENDER.homeStarHaloScale)
    this.rootGroup.add(halo)
  }

  /**
   * 显示着的星团。隐藏的分类只占位：整组不显示、不参与拾取、不计入包围球——
   * 各处「跳过隐藏星团」的遍历只认这两个生成器
   */
  private *shownClusters(): Generator<ClusterNode> {
    for (const cluster of this.clusters.values()) {
      if (cluster.group.visible) yield cluster
    }
  }

  /** 显示着的星团里的星球：所在的星团被隐藏时，星球也不显示、不参与拾取 */
  private *shownPlanets(): Generator<PlanetNode> {
    for (const node of this.planets.values()) {
      if (this.clusters.get(node.clusterId)?.group.visible) yield node
    }
  }

  /** 星球光晕的目标不透明度：状态的光晕不透明度 × 全局系数，再随搜索淡化压暗（dim 为 1 时不压）。建节点与每帧逼近共用 */
  private haloOpacityTarget(visual: PlanetStatusVisual, dim: number): number {
    return visual.haloOpacity * RENDER.haloOpacityScale * (0.35 + dim * 0.65)
  }

  /** 星球整体缩放的目标：状态的基础缩放，再随搜索淡化缩小（dim 为 1 时不缩）。建节点与每帧逼近共用 */
  private planetScaleTarget(scale: number, dim: number): number {
    return scale * (0.55 + dim * 0.45)
  }

  /** 备用链接光环的目标不透明度：备用链接可连接时亮着，其余状态熄灭 */
  private backupRingOpacity(status: ConnectionStatus): number {
    return status === ConnectionStatus.BACKUP_AVAILABLE ? 0.9 : 0
  }

  /** 编辑模式光环的目标不透明度：编辑模式下亮着，否则熄灭 */
  private editRingOpacity(): number {
    return this.editMode ? 0.75 : 0
  }

  /**
   * 建一颗星球。orbitAngle 是初始公转角（重建时由 carryOrbitPhase 按 id 续上，首次构建时就是槽位的基础角）；
   * state 是它重建之前的状态，首次构建、或者它是新来的时没有——那时浮动相位重新随机、浮动时钟与淡化程度从 0 与 1 起步。
   * 随时间平滑过渡的几个量（光晕不透明度、整体缩放、两个光环的不透明度）直接设成当前该有的目标值，不从零淡入。
   */
  private createPlanet(
    site: SceneWebsite,
    clusterGroup: THREE.Group,
    clusterId: number,
    slot: OrbitSlot,
    orbitAngle: number,
    orbitSpeed: number,
    heat: number,
    state: PlanetState | undefined
  ): void {
    const status = site.status
    const visual = statusVisual(status)
    const phase = state?.phase ?? Math.random() * Math.PI * 2
    const bobTime = state?.bobTime ?? 0
    const dim = state?.dim ?? 1

    const group = new THREE.Group()
    group.scale.setScalar(this.planetScaleTarget(visual.scale, dim))
    clusterGroup.add(group)

    const material = new THREE.MeshStandardMaterial({
      color: visual.color,
      emissive: visual.emissive,
      emissiveIntensity: visual.emissiveIntensity,
      roughness: 0.6,
      metalness: 0.05,
      map: this.shared.planetTexture
    })
    this.disposables.push(material)

    const mesh = new THREE.Mesh(this.shared.planetGeometry, material)
    mesh.rotation.x = 0.35
    group.add(mesh)

    // 大气边缘光：套在星球外面、只画背面的一层网格，按法线朝向镜头程度的幂着色（着色器与公式在 atmosphere.ts）。
    // 几何体共享星球的球体，材质每颗一份：颜色要跟着状态色过渡
    const atmosphereMaterial = createAtmosphereMaterial(visual.color, this.disposables)
    const atmosphere = new THREE.Mesh(this.shared.planetGeometry, atmosphereMaterial)
    atmosphere.scale.setScalar(RENDER.atmosphereScale)
    group.add(atmosphere)

    // 贴图光晕比原来小、也比原来淡：光感主要交给辉光。不透明度直接从当前该有的值起步（已含搜索淡化的压暗）
    const haloMaterial = new THREE.SpriteMaterial({
      map: this.shared.haloTexture,
      color: visual.halo,
      transparent: true,
      opacity: this.haloOpacityTarget(visual, dim),
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    this.disposables.push(haloMaterial)
    const halo = new THREE.Sprite(haloMaterial)
    halo.scale.setScalar(LAYOUT.planetRadius * RENDER.haloScale)
    group.add(halo)

    // 备用链接可连接时的蓝色光环。不透明度直接设成当前的目标值：重建后不从 0 淡入
    const backupRingMaterial = new THREE.MeshBasicMaterial({
      // 与「备用链接可连接」的光晕同一个颜色
      color: PLANET_STATUS[ConnectionStatus.BACKUP_AVAILABLE].halo,
      transparent: true,
      opacity: this.backupRingOpacity(status),
      depthWrite: false
    })
    this.disposables.push(backupRingMaterial)
    const backupRing = new THREE.Mesh(this.shared.ringGeometry, backupRingMaterial)
    backupRing.rotation.x = Math.PI / 2
    group.add(backupRing)

    // 编辑模式下的红色光环。同上：编辑模式下重建时它直接是亮的，不灭一下再淡入
    const editRingMaterial = new THREE.MeshBasicMaterial({
      color: RENDER.editRingColor,
      transparent: true,
      opacity: this.editRingOpacity(),
      depthWrite: false
    })
    this.disposables.push(editRingMaterial)
    const editRing = new THREE.Mesh(this.shared.ringGeometry, editRingMaterial)
    editRing.rotation.x = Math.PI / 2.6
    editRing.scale.setScalar(1.12)
    group.add(editRing)

    // 检测中的扫描环
    const scanMaterial = new THREE.MeshBasicMaterial({
      // 与「检测中」的光晕同一个颜色
      color: PLANET_STATUS[ConnectionStatus.CHECKING].halo,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
    this.disposables.push(scanMaterial)
    const scanRing = new THREE.Mesh(this.shared.ringGeometry, scanMaterial)
    scanRing.rotation.x = Math.PI / 2
    scanRing.visible = false
    group.add(scanRing)

    // 夜面城市灯光（阶段 5，§5.9-8）：灯点贴图套在星球表面（半径 × 1.002，避免 z-fighting），
    // 外面再套一层「朝向组」——每帧把朝向组转到「背离主星」的方向，灯点贴图的半球
    // （贴图的右半 = 点亮的夜面）就始终背对主星。灯光明暗按连接状态（不连接的是死星）
    const nightLightsGroup = new THREE.Group()
    group.add(nightLightsGroup)
    const nightLightsMaterial = new THREE.MeshBasicMaterial({
      map: this.shared.nightLightsTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    this.disposables.push(nightLightsMaterial)
    const nightLights = new THREE.Mesh(this.shared.planetGeometry, nightLightsMaterial)
    nightLights.scale.setScalar(NIGHTLIGHTS.scale)
    // 贴图默认整球覆盖；把它沿 x 平移半个半径，让灯点只出现在 x>0 的半球（贴图右半被拉到正面）
    // ——更直接的做法是贴图本身左半透明（createNightLightsTexture 只画右半），
    // 这里保持整球贴图、靠材质 alphaTest？不行。用贴图的 uv 偏移做不到半球裁切，
    // 所以贴图生成时左半就是透明的（见 assets.ts），Mesh 直接套上即可
    nightLightsGroup.add(nightLights)

    // 彗尾（阶段 5，§5.9-6）：tailPoints 个点沿轨道切向的反方向排成一条渐隐带。
    // 位置每帧重写（星球在动）；颜色是一次性的头部色 × 沿点序衰减——头部色跟状态色走，每帧也重写
    const tailCount = COMET.tailPoints
    const tailPositions = new Float32Array(tailCount * 3)
    const tailColors = new Float32Array(tailCount * 3)
    const tailGeometry = new THREE.BufferGeometry()
    const tailPositionAttribute = new THREE.BufferAttribute(tailPositions, 3)
    const tailColorAttribute = new THREE.BufferAttribute(tailColors, 3)
    tailGeometry.setAttribute('position', tailPositionAttribute)
    tailGeometry.setAttribute('color', tailColorAttribute)
    const tailMaterial = new THREE.PointsMaterial({
      map: this.shared.haloTexture,
      size: 0.9,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: COMET.tailOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    this.disposables.push(tailGeometry, tailMaterial)
    const tailPoints = new THREE.Points(tailGeometry, tailMaterial)
    group.add(tailPoints)

    // 图标（加载失败时用站名首字）
    const iconSprite = createCharSprite((site.name.trim() || '?').charAt(0).toUpperCase(), this.disposables)
    group.add(iconSprite)

    if (site.icon) {
      this.loader.load(
        `/api/icons/${site.icon}`,
        texture => {
          if (this.disposed) {
            // 场景已经释放：这张迟到的贴图直接放掉
            texture.dispose()
            return
          }
          texture.colorSpace = THREE.SRGBColorSpace
          this.disposables.push(texture)
          const iconMaterial = iconSprite.material as THREE.SpriteMaterial
          iconMaterial.map = texture
          iconMaterial.needsUpdate = true
        },
        undefined,
        () => {
          // 图标加载失败：保留首字占位
        }
      )
    }

    this.planets.set(site.id, {
      id: site.id,
      name: site.name,
      clusterId,
      group,
      mesh,
      material,
      atmosphereMaterial,
      haloMaterial,
      backupRingMaterial,
      editRingMaterial,
      scanRing,
      scanMaterial,
      iconSprite,
      ring: slot.ring,
      slotAngle: slot.angle,
      orbitAngle,
      orbitSpeed,
      // 迁移不在重建路径上：迁移是「节点不动、槽位参数插值」的操作（planetMigrations），
      // 重建意味着 rank 已经变了、节点按新 rank 全部重建，没有迁移可言
      migration: null,
      nightLights: nightLightsGroup,
      nightLightsMaterial,
      tail: {
        points: tailPoints,
        positionAttribute: tailPositionAttribute,
        colorAttribute: tailColorAttribute
      },
      hoverScale: 1,
      bobTime,
      heat,
      labelKey: labelKey('planet', site.id),
      status,
      dim,
      // 目标淡化程度随后的 setDimmed 会重设
      dimTarget: 1,
      phase,
      dragging: false
    })
  }

  /**
   * 排名迁移（阶段 3，设计 §5.7）：热度变化后名次互换的星球平滑滑到新轨道。
   * migrations 的 ring/slot 来自调用方按新旧两次 assignOrbits 算出的槽位；这里把每个
   * 受影响节点的基础角与角速度从旧槽位插值到新槽位（环半径由新环号决定——迁移把 ring
   * 先落成目标值、半径的过渡由「slotAngle 的基础角插值 + 半径按迁移进度插值」一起呈现，
   * 为此把旧半径与新半径都记进迁移状态，每帧插值位置而不是只插角度）。
   * 星球不在场景里（刚被删除）时跳过；正在拖拽的星球照常迁移（拖拽只改归属，迁移是热度的事）。
   */
  /**
   * 星团迁移（阶段 3）：热度变化后名次互换的星团沿「旧位置 → 新位置」直线滑动
   * （航线本身就是直线——「沿航线滑动」就是走这条线）。1.2 秒 easeInOutCubic；
   * 航线细线的端点与微粒的终点在 update 里每帧跟随当前位置。星团不在场景里时跳过；
   * 幽灵化的星团照常滑（透明度不变）；聚焦 / 锁定的镜头目标点由每帧 retarget 或节点
   * 世界坐标自动跟随，这里不做二次飞行。
   */
  clusterMigrations(migrations: Array<ClusterMigration & { toPosition: { x: number; y: number; z: number } }>): void {
    for (const m of migrations) {
      const node = this.clusters.get(m.id)
      if (!node) continue
      node.migration = {
        fromPosition: node.group.position.clone(),
        toPosition: new THREE.Vector3(m.toPosition.x, m.toPosition.y, m.toPosition.z),
        elapsed: 0
      }
    }
  }
  planetMigrations(migrations: PlanetMigration[]): void {
    for (const m of migrations) {
      const node = this.planets.get(m.id)
      if (!node) continue
      const cluster = this.clusters.get(node.clusterId)
      if (!cluster) continue
      const fromSlotAngle = node.slotAngle
      const toSlotAngle = slotAngle(m.toSlot, m.toSlots, m.toRing)
      const fromRadius = ringRadius(node.ring, cluster.spread)
      const toRadius = ringRadius(m.toRing, cluster.spread)
      // 半径与基础角一起插值：给节点挂一个扩展的迁移状态
      node.migration = {
        fromSlotAngle,
        toSlotAngle,
        fromSpeed: node.orbitSpeed,
        toSpeed: orbitSpeedFor(m.toRing),
        fromRadius,
        toRadius,
        elapsed: 0
      }
      // 目标环号立即落成：标注避让、拾取半径按环半径算的地方每帧用插值半径，ring 只在
      // 迁移结束后才有意义（下一轮迁移的起点）；先落目标值避免迁移途中再触发迁移时起点错乱
      node.ring = m.toRing
    }
  }

  /** 释放星团与星球占的资源并清空（共享的几何体、贴图，以及不随数据重建的背景、航线微粒与后期处理不在其中） */
  private clearObjects(): void {
    this.rootGroup.clear()
    for (const item of this.disposables) {
      item.dispose()
    }
    this.disposables = []
    this.planets.clear()
    this.clusters.clear()
    // 进行中的拖拽随之作废：被拖的星球与落点高亮都属于已经释放的旧对象
    this.planetDrag = null
    this.dropClusterId = null
    this.homeStarMaterial = null
    this.homeStarHaloMaterial = null
  }

  /**
   * 镜头离星图中心最远够得到的距离：停在全景的最远处（全景距离 × maxDistanceFactor），
   * 目标点又挪到最远（包围球半径 × targetLimit）。背景按它放大（见 core/backgroundScale.ts）——
   * 最近的一层星空要放在这之外。公式在 core/framing.ts 的 cameraReachFor
   */
  private cameraReach(): number {
    return cameraReachFor(this.bounds())
  }

  /**
   * 让背景与远裁剪面跟上「镜头够得到的距离」：背景按 core/backgroundScale.ts 算出来的倍数整组放大，
   * 远裁剪面按同一个倍数放大——最远一层星空比最近一层远得多，跟着放大之后可能超出原来的远裁剪面
   * （竖屏或大星图下），不跟上就会被裁掉。缩放量没变时这三件都不做。
   */
  private fitBackground(): void {
    const reach = this.cameraReach()
    const scale = backgroundScaleFor(reach, RENDER.starLayerRadii[0], RENDER.backgroundReachMargin)
    if (scale === this.backgroundScale) return
    this.backgroundScale = scale
    this.background.setCameraReach(reach)
    this.camera.far = CAMERA.far * scale
    this.camera.updateProjectionMatrix()
  }

  /**
   * 聚焦某个星团时的镜头距离（公式值，没按镜头能到的范围钳制）：星团占满视口较短一边的 focusFill。
   * focusView 与 screenPoints 里轨道盘半径的封顶共用，封顶才恰好等于聚焦时轨道盘在屏幕上的半径。
   * 公式在 core/framing.ts 的 focusDistanceFor
   */
  private focusDistance(cluster: ClusterNode): number {
    return focusDistanceFor(cluster.radius, THREE.MathUtils.degToRad(this.camera.fov), this.camera.aspect)
  }

  /** 保证镜头矩阵是最新的：渲染之外做投影或拾取之前先同步一次（Camera.updateMatrixWorld 会一并更新 matrixWorldInverse） */
  private syncCamera(): void {
    this.camera.updateMatrixWorld()
  }

  /** 世界坐标点的视图深度（越小越靠前）；不大于 0 表示在镜头背后 */
  private viewDepth(point: THREE.Vector3): number {
    return -this.tmpView.copy(point).applyMatrix4(this.camera.matrixWorldInverse).z
  }

  /**
   * 世界坐标 → 屏幕坐标（CSS 像素，与画布同原点）；point 会被改写。
   * depth 是视图深度（越小越靠前），radius 是 worldRadius 在屏幕上的像素半径。
   * 点在镜头背后时返回 null：那时的投影是镜像位置，没有意义。
   */
  private project(point: THREE.Vector3, worldRadius: number): (ScreenPoint & { radius: number }) | null {
    if (!this.projectTo(point, worldRadius, this.projected)) return null
    const { x, y, depth, radius } = this.projected
    return { x, y, depth, radius }
  }

  /**
   * 世界坐标 → 屏幕坐标（CSS 像素，与画布同原点），结果写进 out、不新分配对象——标注帧每帧要用它。
   * 算法只有这一份：project 也走这里。point 会被改写。
   * out.depth 是视图深度（越小越靠前），out.radius 是 worldRadius 在屏幕上的像素半径。
   * 点在镜头背后时返回 false：那时的投影是镜像位置，没有意义。
   */
  private projectTo(
    point: THREE.Vector3,
    worldRadius: number,
    out: { x: number; y: number; depth: number; radius: number }
  ): boolean {
    const depth = this.viewDepth(point)
    if (depth <= 0) return false
    point.project(this.camera)
    out.x = (point.x * 0.5 + 0.5) * this.width
    out.y = (-point.y * 0.5 + 0.5) * this.height
    out.depth = depth
    out.radius = worldRadius * this.pixelsPerUnit(depth)
    return true
  }

  /**
   * 标注帧（每帧调用，挂了图层时才算）：把显示着的星团与星球投影到屏幕上，连同障碍圆一起交给图层。
   * 写的全是实例字段里的缓冲，不在每帧里新分配对象。
   * - 锚点是标注的顶边中点：星团标注在核心可见轮廓的正下方（留 anchorGapPx 的空隙），
   *   星球标注在星球屏幕半径之外的正下方（留 leaderPx 的空隙给引线）。镜头背后的不输出。
   * - 障碍：各星团的核心（可见轮廓半径）、屏幕半径超过 obstaclePlanetPx 的星球（取它的屏幕半径），
   *   以及 setLabelBlocks 记下的 HUD 面板矩形。星团名带着自己星团的 id（ownerClusterId），
   *   自己星团里的星球不挡它——星团名只有核心正下方一个锚点，自己的星球公转经过时每圈都要消失一下；
   *   星球名不带，避让规则不变。
   * - 聚焦中不输出星团标注，悬停着的除外——聚焦星团的名字由标牌显示，其余的淡出。
   * - 星球标注的可见规则（2026-12-17 用户设计）：全景（未聚焦任何星团）下星球名一律
   *   不输出——只给悬停的那一颗输出（forced）；聚焦某个星团时输出该星团**全部**星球的
   *   名字（别的星团不输出）。搜索高亮集（setSearchHighlight）里的星球保留原有例外：
   *   被淡化也输出，且与悬停一样是 forced。被搜索淡化的星球不输出名字。
   * - 优先级是 折算热度 × heatWeight − 锚点到画面中心的像素距离；热度是 setData 那一刻折算好的，存在节点上。
   *   悬停或搜索高亮的标注是 forced，排在所有候选的最前面，不靠优先级。
   */
  private updateLabels(dt: number): void {
    const layer = this.labelLayer
    if (!layer) return

    const frames = this.labelFrames
    const obstacles = this.labelObstacles
    const screen = this.labelScreen
    frames.length = 0
    obstacles.length = 0
    this.syncCamera()

    for (const cluster of this.shownClusters()) {
      cluster.core.getWorldPosition(this.labelPoint)
      // 核心在镜头背后：它的标注和障碍圆都不输出
      if (!this.projectTo(this.labelPoint, 0, screen)) continue

      const corePx = silhouetteRadius(cluster.coreRadius, screen.depth, this.pixelsPerUnit(screen.depth))
      const core = this.labelObstacleAt(obstacles.length)
      core.x = screen.x
      core.y = screen.y
      core.radius = corePx
      // 核心的障碍圆不属于「哪个星团里的星球」：池对象上可能留着上一帧的值，显式清掉，它照旧挡自己星团的名字
      core.ownerClusterId = undefined
      obstacles.push(core)

      // 镜头贴到核心上时可见轮廓半径是无穷大，没有可以放的锚点
      const hovered = this.hover?.kind === 'cluster' && this.hover.id === cluster.id
      if ((hovered || this.focusedCategoryId === null) && Number.isFinite(corePx)) {
        const frame = this.labelFrameAt(frames.length)
        frame.key = cluster.labelKey
        frame.x = screen.x
        frame.y = screen.y + corePx + LABELS.anchorGapPx
        frame.priority = this.labelPriority(cluster.heat, frame.x, frame.y)
        frame.baseOpacity = 1
        frame.forced = hovered
        frame.highlight = hovered
        frame.ownerClusterId = cluster.id
        frames.push(frame)
      }
    }

    for (const node of this.shownPlanets()) {
      node.group.getWorldPosition(this.labelPoint)
      // 屏幕半径与 screenPoints() 同一算法：星球半径 × 当前缩放
      if (!this.projectTo(this.labelPoint, LAYOUT.planetRadius * node.group.scale.x, screen)) continue

      if (screen.radius > LABELS.obstaclePlanetPx) {
        const planet = this.labelObstacleAt(obstacles.length)
        planet.x = screen.x
        planet.y = screen.y
        planet.radius = screen.radius
        planet.ownerClusterId = node.clusterId
        obstacles.push(planet)
      }

      // shownPlanets 只产出显示着的星团里的星球，这里取不到只是类型上的可能
      const cluster = this.clusters.get(node.clusterId)
      if (!cluster) continue
      const searchHighlighted = this.searchHighlight.has(node.id)
      const hovered = this.hover?.kind === 'planet' && this.hover.id === node.id
      // 星球标注的可见规则（2026-12-17 用户设计）：
      // - 全景（未聚焦）：一律不显示星球名，只显示悬停的那一颗——远处的星球名不再挡在
      //   前景星团/星球上
      // - 聚焦某个星团：显示这个星团**全部**星球的名字（别的星团不显示）
      // - 搜索高亮集：保留原有的强制显示例外（匹配的星球暗处也要显名）
      const focusedCluster = this.focusedCategoryId === node.clusterId
      if (!hovered && !searchHighlighted && !focusedCluster) continue
      // 被搜索淡化的星球不显示名字（搜索高亮的例外照旧）
      if (node.dimTarget !== 1 && !searchHighlighted && !hovered) continue

      const frame = this.labelFrameAt(frames.length)
      frame.key = node.labelKey
      frame.x = screen.x
      frame.y = screen.y + screen.radius + LABELS.leaderPx
      frame.priority = this.labelPriority(node.heat, frame.x, frame.y)
      // 搜索高亮的名字按设计要「强制显示」：基准不透明度给足 1，不吃远处的图标减淡
      //（悬停例外维持原样：跟着接近度走）
      frame.baseOpacity = searchHighlighted ? 1 : iconOpacityFor(cluster.proximity)
      // 悬停与搜索高亮都是例外：一定显示（不参与避让）、画在最上层
      frame.forced = hovered || searchHighlighted
      frame.highlight = hovered
      // 星球名不带 ownerClusterId（池对象上一帧可能是星团名，要显式清掉）
      frame.ownerClusterId = undefined
      frames.push(frame)
    }

    // 盖在标注上面的 HUD 面板：直接把存着的矩形对象并进来，不新分配
    for (const block of this.labelBlocks) {
      obstacles.push(block)
    }

    this.labelViewport.width = this.width
    this.labelViewport.height = this.height
    layer.update(frames, obstacles, this.labelViewport, dt)
  }

  /** 标注的排布优先级：折算热度 × heatWeight − 锚点到画面中心的像素距离 */
  private labelPriority(heat: number, x: number, y: number): number {
    return heat * LABELS.heatWeight - Math.hypot(x - this.width / 2, y - this.height / 2)
  }

  /** 第 index 个标注帧的缓冲对象（不够时补一个）：帧对象逐帧复用，只在数量变多时新分配 */
  private labelFrameAt(index: number): LabelFrame {
    let frame = this.labelFramePool[index]
    if (!frame) {
      frame = { key: '', x: 0, y: 0, priority: 0, baseOpacity: 0, forced: false, highlight: false }
      this.labelFramePool[index] = frame
    }
    return frame
  }

  /** 第 index 个障碍圆的缓冲对象（不够时补一个）：同 labelFrameAt */
  private labelObstacleAt(index: number): Obstacle {
    let obstacle = this.labelObstaclePool[index]
    if (!obstacle) {
      obstacle = { x: 0, y: 0, radius: 0 }
      this.labelObstaclePool[index] = obstacle
    }
    return obstacle
  }

  /** 视图深度为 depth 的地方，单位世界长度在屏幕上的像素数（CSS 像素）；投影与轨道盘半径的封顶共用 */
  private pixelsPerUnit(depth: number): number {
    // 只算垂直视场角，不走 core/framing.ts：那条路每次多算一个这里用不到的水平视场角，
    // 而 screenPoints() 每次要调「星球数 + 采样点数 × 星团数」遍
    const fovV = THREE.MathUtils.degToRad(this.camera.fov)
    return this.height / 2 / (Math.tan(fovV / 2) * Math.max(depth, 1e-6))
  }

  /** 画布的像素比：设备像素比，封顶到 RENDER.pixelRatioMax */
  private pixelRatio(): number {
    return Math.min(window.devicePixelRatio, RENDER.pixelRatioMax)
  }
}
