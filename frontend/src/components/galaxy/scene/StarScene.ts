// three.js 星图场景：布局落地、每帧更新、投影与渲染。
// 本模块不读 store、不碰 Vue 状态：数据由 GalaxyView 组装成 SceneData 传进来。

import * as THREE from 'three'
import { ConnectionStatus } from '@/types'
import { CAMERA, LAYOUT, PICKING } from '../settings'
import { accentForCategory } from '../accents'
import { vec3, type Vec3 } from '../core/vec'
import { clusterRadius, coreRadius } from '../core/clusterOrbits'
import { decayHeat } from '../core/heat'
import { layoutStarMap, type ClusterSpec } from '../core/starMapLayout'
import { clampPolar, sphericalFromDirection } from '../core/spherical'
import type { ClusterScreen, Pick, PlanetScreen, ScreenPoint } from '../core/picking'
import { overviewStateFor, type CameraRig, type CameraRigBounds, type CameraState } from '../core/cameraRig'
import {
  PLANET_RADIUS,
  createCharSprite,
  createHaloTexture,
  createLabelSprite,
  createPlanetTexture,
  type Disposable
} from './assets'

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
    behind: boolean
    screen: { x: number; y: number; radius: number }
  }>
  planets: Array<{ id: number; name: string; clusterId: number; position: Vec3; orbitRadius: number; behind: boolean; screen: { x: number; y: number; radius: number } }>
}

interface StatusVisual {
  color: number
  emissive: number
  emissiveIntensity: number
  halo: number
  haloOpacity: number
  scale: number
  spin: number
  bob: number
}

const statusVisual = (status: ConnectionStatus): StatusVisual => {
  switch (status) {
    case ConnectionStatus.AVAILABLE:
      return { color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 0.85, halo: 0x34d399, haloOpacity: 0.8, scale: 1.06, spin: 0.9, bob: 0.14 }
    case ConnectionStatus.BACKUP_AVAILABLE:
      return { color: 0x34d399, emissive: 0x0ea5e9, emissiveIntensity: 0.7, halo: 0x60a5fa, haloOpacity: 0.7, scale: 1.04, spin: 0.8, bob: 0.12 }
    case ConnectionStatus.UNAVAILABLE:
      // 不可连接：灰色、死气沉沉——几乎不自转、无光晕、不浮动
      return { color: 0x4b5563, emissive: 0x1f2937, emissiveIntensity: 0.12, halo: 0x6b7280, haloOpacity: 0.04, scale: 0.9, spin: 0.04, bob: 0 }
    case ConnectionStatus.CHECKING:
      return { color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.1, halo: 0xfbbf24, haloOpacity: 0.6, scale: 1.08, spin: 3.4, bob: 0.05 }
    default:
      return { color: 0x93a6c8, emissive: 0x2a3952, emissiveIntensity: 0.5, halo: 0x94a3b8, haloOpacity: 0.24, scale: 1, spin: 0.45, bob: 0.04 }
  }
}

// 星团里的环：星球按环排在星团里（Task 12 会换成 core 的 assignOrbits / ringRadius）
const RING_BASE = 3.7
const RING_GAP = 2.9

const packRings = (count: number): number[] => {
  const rings: number[] = []
  let remaining = count
  let ring = 0
  while (remaining > 0) {
    const capacity = 6 + ring * 4
    const size = Math.min(capacity, remaining)
    rings.push(size)
    remaining -= size
    ring++
  }
  return rings
}

// 主星：原点处的暖白色发光球加一圈小光晕（设计：小而亮，泛光不能盖住最近的星团）。
// 光晕精灵的边长 = 主星半径 × HOME_HALO_SCALE
const HOME_STAR_COLOR = 0xfff1d6
const HOME_HALO_SCALE = 4
const HOME_HALO_OPACITY = 0.85

// 航线不透明度 = 基础值 + 热度加成 × 热度占比（该星团热度 ÷ 最热星团热度）
const ROUTE_BASE_OPACITY = 0.08
const ROUTE_HEAT_OPACITY = 0.3

// 拖拽落点的星团核心：在它本来的半径上放大到这个倍数
const CORE_DROP_SCALE = 1.5

interface PlanetNode {
  id: number
  name: string
  clusterId: number
  group: THREE.Group
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
  haloMaterial: THREE.SpriteMaterial
  backupRingMaterial: THREE.MeshBasicMaterial
  editRingMaterial: THREE.MeshBasicMaterial
  scanRing: THREE.Mesh
  scanMaterial: THREE.MeshBasicMaterial
  iconSprite: THREE.Sprite
  orbitRadius: number
  orbitAngle: number
  orbitSpeed: number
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
  // 轨道面在世界坐标里的法向（也就是这个星团的航线方向），轨道盘拾取按它求交
  axis: THREE.Vector3
  // 星团包围半径（最外环之外再留一圈余量）
  radius: number
  // 最外环的半径，也就是轨道盘的大小；没有星球时为 0
  orbitRadius: number
  // 按热度排出的名次，0 = 离主星最近
  rank: number
  accent: string
}

export class StarScene {
  readonly camera: THREE.PerspectiveCamera

  // 调试用：挂上镜头状态机后 debugState() 才报得出镜头；由 GalaxyView 赋值
  rig: CameraRig | null = null

  private readonly renderer: THREE.WebGLRenderer
  private readonly starField: THREE.Points
  private readonly world = new THREE.Scene()
  private readonly rootGroup = new THREE.Group()
  private readonly shared = {
    planetGeometry: new THREE.SphereGeometry(PLANET_RADIUS, 40, 28),
    coreGeometry: new THREE.SphereGeometry(1, 32, 24),
    ringGeometry: new THREE.TorusGeometry(PLANET_RADIUS * 1.45, 0.03, 8, 64),
    haloTexture: null as THREE.Texture | null,
    planetTexture: null as THREE.Texture | null
  }

  private readonly loader = new THREE.TextureLoader()
  private readonly raycaster = new THREE.Raycaster()
  private readonly ndc = new THREE.Vector2()
  private readonly galaxyPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private readonly tmpPlane = new THREE.Plane()
  private readonly tmpColor = new THREE.Color()
  private readonly tmpVector = new THREE.Vector3()
  private readonly tmpVector2 = new THREE.Vector3()
  private readonly tmpView = new THREE.Vector3()
  // 星团组的局部 Y 轴：轨道环与星球所在的局部 XZ 平面的法向
  private readonly localUp = new THREE.Vector3(0, 1, 0)
  // 原点：主星所在，也是每条航线的起点
  private readonly origin = new THREE.Vector3(0, 0, 0)

  private readonly planets = new Map<number, PlanetNode>()
  private readonly clusters = new Map<number, ClusterNode>()
  private planetMeshes: THREE.Mesh[] = []
  private disposables: Disposable[] = []

  // 画布尺寸（CSS 像素）：屏幕坐标与宽高比都以它为准
  private width = 1
  private height = 1
  // 场景自己的时钟（秒）：呼吸、闪烁等周期动画用它
  private time = 0
  // 全图包围球半径（以星图中心为球心）
  private mapRadius = LAYOUT.homeStarRadius
  private editMode = false
  private dropClusterId: number | null = null
  private hover: Pick = null
  private disposed = false

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setClearColor(0x05070f, 1)

    this.world.fog = new THREE.FogExp2(0x05070f, 0.0035)

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 4000)

    this.world.add(new THREE.AmbientLight(0x93a5c8, 1.15))
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.7)
    keyLight.position.set(40, 80, 50)
    this.world.add(keyLight)

    this.shared.haloTexture = createHaloTexture()
    this.shared.planetTexture = createPlanetTexture()

    // 星空背景
    const starCount = 3200
    const positions = new Float32Array(starCount * 3)
    const colors = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const radius = 260 + Math.random() * 700
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = radius * Math.cos(phi)
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta)

      const tint = Math.random()
      colors[i * 3] = 0.75 + tint * 0.25
      colors[i * 3 + 1] = 0.8 + tint * 0.2
      colors[i * 3 + 2] = 0.9 + tint * 0.1
    }
    const starGeometry = new THREE.BufferGeometry()
    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    starGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const starMaterial = new THREE.PointsMaterial({
      size: 1.7,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.85
    })
    this.starField = new THREE.Points(starGeometry, starMaterial)
    this.world.add(this.starField)

    this.world.add(this.rootGroup)
  }

  resize(width: number, height: number): void {
    this.width = width || 1
    this.height = height || 1
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
  }

  /**
   * 整体重建（先释放旧对象）：主星在原点，每个分类一个星团摆进三维星图（越热的离主星越近），
   * 每个显示着的星团一条航线连到主星。
   */
  setData(data: SceneData): void {
    this.clearObjects()

    // 布局按全部分类算，隐藏的也占位——隐藏一个分类不会让其余星团挪动。
    // 星团热度 = 里面各星球折算到现在的热度之和；主色只由分类 id 决定
    const layouts = data.categories.map(category => {
      const sites = data.websites
        .filter(site => site.categoryId === category.id)
        .sort((a, b) => b.sortOrder - a.sortOrder)
      return {
        category,
        sites,
        rings: packRings(sites.length),
        radius: clusterRadius(sites.length),
        heat: sites.reduce((sum, site) => sum + decayHeat(site.heat, site.heatAt, data.now), 0),
        accent: accentForCategory(category.id)
      }
    })
    const specs: ClusterSpec[] = layouts.map(layout => ({
      id: layout.category.id,
      radius: layout.radius,
      heat: layout.heat,
      sortOrder: layout.category.sortOrder,
      planetCount: layout.sites.length,
      visible: layout.category.visible
    }))
    const placementById = new Map(layoutStarMap(specs).map(placement => [placement.id, placement] as const))
    // 航线的热度占比 = 该星团热度 ÷ 最热星团热度；全都没有热度时（maxHeat 为 0）一律取 0
    const maxHeat = Math.max(0, ...specs.map(spec => spec.heat))

    this.createHomeStar()

    layouts.forEach(layout => {
      const placement = placementById.get(layout.category.id)
      // 一定找得到：落位就是按这些分类算出来的
      if (!placement) return
      const { category, accent } = layout
      const center = new THREE.Vector3(placement.position.x, placement.position.y, placement.position.z)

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
      nebula.scale.setScalar(layout.radius * 3.4)
      group.add(nebula)

      // 星团核心：半径随星球数变大
      const coreMaterial = new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: 1.25,
        roughness: 0.35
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
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
      this.disposables.push(coreHaloMaterial)
      const coreHalo = new THREE.Sprite(coreHaloMaterial)
      coreHalo.scale.setScalar(7.5)
      group.add(coreHalo)

      // 星团名称
      const label = createLabelSprite(layout.category.name, this.disposables)
      label.position.set(0, 1.2, -(layout.radius + 1.6))
      group.add(label)

      // 轨道
      layout.rings.forEach((_, ringIndex) => {
        const orbitRadius = RING_BASE + ringIndex * RING_GAP
        const points: THREE.Vector3[] = []
        const segments = 96
        for (let i = 0; i < segments; i++) {
          const angle = (i / segments) * Math.PI * 2
          points.push(new THREE.Vector3(Math.cos(angle) * orbitRadius, 0, Math.sin(angle) * orbitRadius))
        }
        const orbitGeometry = new THREE.BufferGeometry().setFromPoints(points)
        const orbitMaterial = new THREE.LineBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.16
        })
        this.disposables.push(orbitGeometry, orbitMaterial)
        group.add(new THREE.LineLoop(orbitGeometry, orbitMaterial))
      })

      // 星球
      let siteIndex = 0
      layout.rings.forEach((ringSize, ringIndex) => {
        const orbitRadius = RING_BASE + ringIndex * RING_GAP
        const direction = ringIndex % 2 === 0 ? 1 : -1
        const orbitSpeed = (0.32 / (1 + ringIndex * 0.4)) * direction

        for (let i = 0; i < ringSize; i++) {
          const site = layout.sites[siteIndex++]
          if (!site) continue
          this.createPlanet(site, group, category.id, orbitRadius, (i / ringSize) * Math.PI * 2 + ringIndex * 0.8, orbitSpeed)
        }
      })

      // 航线：主星到星团核心的一条细线，越热的星团越亮
      if (category.visible) {
        const routeGeometry = new THREE.BufferGeometry().setFromPoints([this.origin, center])
        const routeMaterial = new THREE.LineBasicMaterial({
          color: accent,
          transparent: true,
          opacity: ROUTE_BASE_OPACITY + ROUTE_HEAT_OPACITY * (maxHeat > 0 ? layout.heat / maxHeat : 0)
        })
        this.disposables.push(routeGeometry, routeMaterial)
        this.rootGroup.add(new THREE.Line(routeGeometry, routeMaterial))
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
        radius: layout.radius,
        orbitRadius: layout.rings.length === 0 ? 0 : RING_BASE + (layout.rings.length - 1) * RING_GAP,
        rank: placement.rank,
        accent
      })
    })

    // 包围球的球心固定在原点，半径取到最远的可见星团：保证全景里不会有星团被裁掉
    let extent = 0
    for (const cluster of this.clusters.values()) {
      if (!cluster.group.visible) continue
      extent = Math.max(extent, cluster.center.length() + cluster.radius)
    }
    // 没有可见星团时用主星的半径兜底，保证全景距离大于 0
    this.mapRadius = Math.max(extent, LAYOUT.homeStarRadius)
  }

  /** 更新连接状态（只改状态，不重建对象） */
  setStatuses(statuses: Array<{ id: number; status: ConnectionStatus }>): void {
    for (const { id, status } of statuses) {
      const node = this.planets.get(id)
      if (node) node.status = status
    }
  }

  /** 搜索淡化：keepIds 为 null 时不淡化；否则只有其中的星球保持亮度 */
  setDimmed(keepIds: ReadonlySet<number> | null): void {
    for (const node of this.planets.values()) {
      node.dimTarget = keepIds === null || keepIds.has(node.id) ? 1 : 0.16
    }
  }

  setEditMode(on: boolean): void {
    this.editMode = on
  }

  /** 每帧更新对象并渲染；hover 是当前悬停的目标 */
  update(dt: number, hover: Pick): void {
    this.hover = hover
    this.time += dt
    const time = this.time

    this.starField.rotation.y = time * 0.006

    // 星团核心呼吸 + 拖拽目标高亮
    for (const cluster of this.clusters.values()) {
      const isDropTarget = this.dropClusterId === cluster.id
      // 基准半径随星球数变大；拖拽落点在它上面再放大
      const targetScale = cluster.coreRadius * (isDropTarget ? CORE_DROP_SCALE : 1)
      const current = cluster.core.scale.x
      cluster.core.scale.setScalar(current + (targetScale - current) * 0.15)
      cluster.coreMaterial.emissiveIntensity = 1.15 + Math.sin(time * 1.6 + cluster.center.x) * 0.25
    }

    // 星球
    for (const node of this.planets.values()) {
      const visual = statusVisual(node.status)

      // 轨道运动（拖拽中的星球暂停）
      if (!node.dragging) {
        node.orbitAngle += node.orbitSpeed * dt
        const bob = visual.bob * Math.sin(time * 1.3 + node.phase)
        node.group.position.set(
          Math.cos(node.orbitAngle) * node.orbitRadius,
          bob,
          Math.sin(node.orbitAngle) * node.orbitRadius
        )
      }

      // 自转
      node.mesh.rotation.y += visual.spin * dt

      // 颜色与光晕过渡
      node.material.color.lerp(this.tmpColor.setHex(visual.color), 0.08)
      node.material.emissive.lerp(this.tmpColor.setHex(visual.emissive), 0.08)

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
      node.material.emissiveIntensity += (emissiveTarget - node.material.emissiveIntensity) * 0.1

      node.haloMaterial.color.lerp(this.tmpColor.setHex(visual.halo), 0.08)
      const haloTarget = visual.haloOpacity * (0.35 + node.dim * 0.65)
      node.haloMaterial.opacity += (haloTarget - node.haloMaterial.opacity) * 0.1

      // 搜索淡化
      node.dim += (node.dimTarget - node.dim) * 0.12
      const currentScale = node.group.scale.x
      const targetScale = scaleTarget * (0.55 + node.dim * 0.45)
      node.group.scale.setScalar(currentScale + (targetScale - currentScale) * 0.12)

      // 备用链接光环
      const backupTarget = node.status === ConnectionStatus.BACKUP_AVAILABLE ? 0.9 : 0
      node.backupRingMaterial.opacity += (backupTarget - node.backupRingMaterial.opacity) * 0.1

      // 编辑模式光环
      const editTarget = this.editMode ? 0.75 : 0
      node.editRingMaterial.opacity += (editTarget - node.editRingMaterial.opacity) * 0.12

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

      // 图标始终朝向镜头并略微前置，避免被球体遮挡
      node.group.getWorldPosition(this.tmpVector)
      this.tmpVector2.copy(this.camera.position).sub(this.tmpVector).normalize()
      node.iconSprite.position.copy(this.tmpVector2).multiplyScalar(PLANET_RADIUS * 1.05)
      ;(node.iconSprite.material as THREE.SpriteMaterial).opacity = 0.35 + node.dim * 0.65
    }

    this.renderer.render(this.world, this.camera)
  }

  /** 沿星球做射线检测；没碰到星球时，看指针射线落在哪个星团的轨道盘里 */
  pickByRay(ndcX: number, ndcY: number): Pick {
    this.syncCamera()
    this.raycaster.setFromCamera(this.ndc.set(ndcX, ndcY), this.camera)
    const hits = this.raycaster.intersectObjects(this.planetMeshes, false)
    if (hits.length > 0) {
      return { kind: 'planet', id: hits[0].object.userData.id as number }
    }

    // 星团级别的拾取：射线与每个星团的轨道盘（过核心、法向为该星团 axis 的平面上的圆盘）求交，取盘内离核心最近的。
    // 各个星团的轨道面朝向不同，所以逐个求交：射线与其中一个盘面平行（或者交点在镜头背后），不代表打不中别的星团
    let best: ClusterNode | null = null
    let bestDistance = Infinity
    const point = new THREE.Vector3()
    for (const cluster of this.clusters.values()) {
      if (!cluster.group.visible) continue
      if (!this.raycaster.ray.intersectPlane(this.tmpPlane.setFromNormalAndCoplanarPoint(cluster.axis, cluster.center), point)) continue
      const distance = point.distanceTo(cluster.center)
      if (distance <= cluster.radius + 1 && distance < bestDistance) {
        best = cluster
        bestDistance = distance
      }
    }
    return best ? { kind: 'cluster', id: best.id } : null
  }

  /**
   * 编辑模式拖动星球：让它跟着指针沿星系平面（y=0）移动，
   * 并返回离它最近的星团 id（落点）；星球已不在场景里时返回 null。
   */
  dragPlanetOnPlane(id: number, ndcX: number, ndcY: number): number | null {
    const node = this.planets.get(id)
    if (!node) return null

    node.dragging = true
    this.syncCamera()
    this.raycaster.setFromCamera(this.ndc.set(ndcX, ndcY), this.camera)
    const point = new THREE.Vector3()
    const home = this.clusters.get(node.clusterId)
    if (home && this.raycaster.ray.intersectPlane(this.galaxyPlane, point)) {
      node.group.position.set(point.x - home.center.x, 0, point.z - home.center.z)
    }

    // 落点：离星球最近的星团（隐藏的星团只占位，不能当落点）
    let nearest: ClusterNode | null = null
    let nearestDistance = Infinity
    const dragPoint = new THREE.Vector3()
    node.group.getWorldPosition(dragPoint)
    for (const cluster of this.clusters.values()) {
      if (!cluster.group.visible) continue
      const distance = Math.hypot(dragPoint.x - cluster.center.x, dragPoint.z - cluster.center.z)
      if (distance < nearestDistance) {
        nearest = cluster
        nearestDistance = distance
      }
    }
    return nearest?.id ?? null
  }

  /** 拖拽落点的高亮：目标星团的核心放大 */
  setDropTarget(clusterId: number | null): void {
    this.dropClusterId = clusterId
  }

  /** 结束拖拽：清掉高亮，星球回到公转位置 */
  endDrag(): void {
    this.dropClusterId = null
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
   * 星球与星团在屏幕上的位置（CSS 像素）、视图深度与渲染半径（像素）。
   * 只返回镜头前方的目标：镜头背后的投影是镜像位置，进了拾取会点错。
   */
  screenPoints(): { planets: PlanetScreen[]; clusters: ClusterScreen[] } {
    this.syncCamera()
    const point = new THREE.Vector3()

    const planets: PlanetScreen[] = []
    for (const node of this.planets.values()) {
      // 隐藏的星团整组不参与拾取，它的星球也不返回
      if (!this.isShown(node)) continue
      node.group.getWorldPosition(point)
      const projected = this.project(point, PLANET_RADIUS * node.group.scale.x)
      if (projected) planets.push({ id: node.id, ...projected })
    }

    const clusters: ClusterScreen[] = []
    for (const cluster of this.clusters.values()) {
      if (!cluster.group.visible) continue
      cluster.core.getWorldPosition(point)
      const center = this.project(point, 0)
      // 核心在镜头背后：整个星团都不返回
      if (!center) continue

      // 轨道盘半径：核心到最外环上若干采样点的屏幕距离的最大值（落在镜头背后的采样点不算）
      let radius = 0
      for (let i = 0; i < PICKING.orbitSamplePoints; i++) {
        const angle = (i / PICKING.orbitSamplePoints) * Math.PI * 2
        cluster.group.localToWorld(
          point.set(Math.cos(angle) * cluster.orbitRadius, 0, Math.sin(angle) * cluster.orbitRadius)
        )
        const edge = this.project(point, 0)
        if (edge) radius = Math.max(radius, Math.hypot(edge.x - center.x, edge.y - center.y))
      }
      clusters.push({ id: cluster.id, x: center.x, y: center.y, depth: center.depth, radius })
    }

    return { planets, clusters }
  }

  /**
   * 聚焦某个星团时的镜头状态：目标点是星团核心，镜头停在星团外侧、沿航线回望主星
   * （方位角与极角取航线的方向，极角收进镜头能到的范围，所以镜头正对轨道面），
   * 距离让星团占满视口较短一边的 focusFill。
   * categoryId 为 null、该星团不在场景里、或者它被隐藏时回全景，此时 clusterId 为 null。
   */
  focusView(categoryId: number | null): { state: CameraState; clusterId: number | null } {
    const cluster = categoryId === null ? undefined : this.clusters.get(categoryId)
    if (!cluster || !cluster.group.visible) {
      return { state: overviewStateFor(this.bounds()), clusterId: null }
    }

    const { fovV, fovH } = this.lens()
    const distance = cluster.radius / (CAMERA.focusFill * Math.min(Math.tan(fovV / 2), Math.tan(fovH / 2)))
    const maxDistance = this.overviewDistance() * CAMERA.maxDistanceFactor
    const { azimuth, polar } = sphericalFromDirection(cluster.axis)
    return {
      state: {
        ...overviewStateFor(this.bounds()),
        target: vec3(cluster.center.x, cluster.center.y, cluster.center.z),
        azimuth,
        polar: clampPolar(polar),
        distance: Math.min(Math.max(distance, CAMERA.minDistance), maxDistance)
      },
      clusterId: cluster.id
    }
  }

  /** 全景距离：站在这里，全图包围球恰好占满较小的那个视场角，再留一圈 overviewPadding */
  overviewDistance(): number {
    const { fovV, fovH } = this.lens()
    return (this.mapRadius / Math.sin(Math.min(fovV, fovH) / 2)) * CAMERA.overviewPadding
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
    for (const cluster of this.clusters.values()) {
      if (!cluster.group.visible) continue
      clusters.push({
        id: cluster.id,
        name: cluster.name,
        position: vec3(cluster.center.x, cluster.center.y, cluster.center.z),
        radius: cluster.radius,
        rank: cluster.rank,
        accent: cluster.accent,
        behind: this.viewDepth(cluster.core.getWorldPosition(point)) <= 0,
        screen: toScreen(clusterScreens.get(cluster.id))
      })
    }

    const planets: StarMapDebug['planets'] = []
    for (const node of this.planets.values()) {
      if (!this.isShown(node)) continue
      node.group.getWorldPosition(point)
      planets.push({
        id: node.id,
        name: node.name,
        clusterId: node.clusterId,
        position: vec3(point.x, point.y, point.z),
        orbitRadius: node.orbitRadius,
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
    this.starField.geometry.dispose()
    ;(this.starField.material as THREE.Material).dispose()
    this.renderer.dispose()
    this.world.clear()
    this.disposed = true
  }

  // ============ 内部 ============
  /** 主星：原点处的暖白色发光球加一圈小光晕；几何体用共享的单位球，半径靠缩放 */
  private createHomeStar(): void {
    // 不受灯光影响，自己发亮
    const material = new THREE.MeshBasicMaterial({ color: HOME_STAR_COLOR })
    this.disposables.push(material)
    const star = new THREE.Mesh(this.shared.coreGeometry, material)
    star.scale.setScalar(LAYOUT.homeStarRadius)
    this.rootGroup.add(star)

    const haloMaterial = new THREE.SpriteMaterial({
      map: this.shared.haloTexture,
      color: HOME_STAR_COLOR,
      transparent: true,
      opacity: HOME_HALO_OPACITY,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    this.disposables.push(haloMaterial)
    const halo = new THREE.Sprite(haloMaterial)
    halo.scale.setScalar(LAYOUT.homeStarRadius * HOME_HALO_SCALE)
    this.rootGroup.add(halo)
  }

  /** 星球所在的星团是否显示着：隐藏的分类只占位，整组不显示、不参与拾取 */
  private isShown(node: PlanetNode): boolean {
    return this.clusters.get(node.clusterId)?.group.visible === true
  }

  private createPlanet(
    site: SceneWebsite,
    clusterGroup: THREE.Group,
    clusterId: number,
    orbitRadius: number,
    orbitAngle: number,
    orbitSpeed: number
  ): void {
    const status = site.status
    const visual = statusVisual(status)

    const group = new THREE.Group()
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
    mesh.userData = { type: 'planet', id: site.id }
    mesh.rotation.x = 0.35
    group.add(mesh)
    // 隐藏的星团整组不参与拾取，它的星球不进射线检测的名单
    if (clusterGroup.visible) this.planetMeshes.push(mesh)

    const haloMaterial = new THREE.SpriteMaterial({
      map: this.shared.haloTexture,
      color: visual.halo,
      transparent: true,
      opacity: visual.haloOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    this.disposables.push(haloMaterial)
    const halo = new THREE.Sprite(haloMaterial)
    halo.scale.setScalar(PLANET_RADIUS * 4.6)
    group.add(halo)

    // 备用链接可连接时的蓝色光环
    const backupRingMaterial = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
    this.disposables.push(backupRingMaterial)
    const backupRing = new THREE.Mesh(this.shared.ringGeometry, backupRingMaterial)
    backupRing.rotation.x = Math.PI / 2
    group.add(backupRing)

    // 编辑模式下的红色光环
    const editRingMaterial = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
    this.disposables.push(editRingMaterial)
    const editRing = new THREE.Mesh(this.shared.ringGeometry, editRingMaterial)
    editRing.rotation.x = Math.PI / 2.6
    editRing.scale.setScalar(1.12)
    group.add(editRing)

    // 检测中的扫描环
    const scanMaterial = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
    this.disposables.push(scanMaterial)
    const scanRing = new THREE.Mesh(this.shared.ringGeometry, scanMaterial)
    scanRing.rotation.x = Math.PI / 2
    scanRing.visible = false
    group.add(scanRing)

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
      haloMaterial,
      backupRingMaterial,
      editRingMaterial,
      scanRing,
      scanMaterial,
      iconSprite,
      orbitRadius,
      orbitAngle,
      orbitSpeed,
      status,
      dim: 1,
      dimTarget: 1,
      phase: Math.random() * Math.PI * 2,
      dragging: false
    })
  }

  /** 释放星团与星球占的资源并清空（共享的几何体、贴图与星空不在其中） */
  private clearObjects(): void {
    this.rootGroup.clear()
    for (const item of this.disposables) {
      item.dispose()
    }
    this.disposables = []
    this.planets.clear()
    this.clusters.clear()
    this.planetMeshes = []
    this.dropClusterId = null
  }

  /** 垂直与水平视场角（弧度） */
  private lens(): { fovV: number; fovH: number } {
    const fovV = THREE.MathUtils.degToRad(this.camera.fov)
    return { fovV, fovH: 2 * Math.atan(Math.tan(fovV / 2) * this.camera.aspect) }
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
    const depth = this.viewDepth(point)
    if (depth <= 0) return null
    point.project(this.camera)
    const fovV = THREE.MathUtils.degToRad(this.camera.fov)
    const pixelsPerUnit = this.height / 2 / (Math.tan(fovV / 2) * Math.max(depth, 1e-6))
    return {
      x: (point.x * 0.5 + 0.5) * this.width,
      y: (-point.y * 0.5 + 0.5) * this.height,
      depth,
      radius: worldRadius * pixelsPerUnit
    }
  }
}
