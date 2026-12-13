// 航线微粒：所有可见航线的微粒放在同一个 THREE.Points 里（一次画完），每条航线上 RENDER.routeParticlesPerRoute 颗，
// 从主星流向星团核心、循环往复。速度与亮度随航线的热度占比升高，颜色取星团主色。
// 相位、进度、速度与亮度的算法在 core/routeParticles.ts；本模块只管 three.js 的缓冲区与材质。
// 航线隐藏 / 数据重建时由 StarScene 重新调 setRoutes，旧的缓冲区与材质随之释放。

import * as THREE from 'three'
import { RENDER } from '../settings'
import { particleBrightness, particlePhase, particleProgress, particleSpeed } from '../core/routeParticles'
import { createDotTexture } from './assets'

/** 一条要画微粒的航线 */
export interface RouteParticleRoute {
  // 星团 id：航线上各颗微粒的相位按它错开，同一个星团每次重建都从同样的位置出发
  id: number
  // 终点：星团核心的世界坐标（起点总是原点处的主星）
  to: THREE.Vector3
  // 该星团的热度占比（0–1）：微粒的速度与亮度由它定
  heatShare: number
  // 星团主色（#rrggbb）
  color: string
}
/** 一批航线的缓冲区与材质：setRoutes 整体换掉 */
interface Buffers {
  geometry: THREE.BufferGeometry
  material: THREE.PointsMaterial
  // 微粒的位置（xyz）：起点是原点，update 每帧按「终点 × 进度」改写
  positions: Float32Array
  positionAttribute: THREE.BufferAttribute
  // 每条航线建缓冲时算好的基础颜色（星团主色 × 基础亮度）与星团 id：setRouteBrightness 按它找航线，
  // 顶点颜色 = 基础颜色 × 亮度乘子，直接重写、不累乘
  routes: Array<{ to: THREE.Vector3; speed: number; phases: number[]; id: number; baseColor: THREE.Color }>
}

/**
 * 微粒在航线上的相位索引 → 顶点颜色下标：同一条航线上第 particle 颗微粒占 colors 里的一段。
 * setRouteBrightness 按它逐条改写颜色，不重建缓冲区
 */
function colorOffset(routeIndex: number, particle: number, perRoute: number): number {
  return (routeIndex * perRoute + particle) * 3
}

/** 按航线建缓冲区：每颗微粒的颜色与相位在这里定下，位置先都放在原点；材质用 dotTexture 把点画成圆形的软点 */
function buildRoutes(routes: readonly RouteParticleRoute[], dotTexture: THREE.Texture): Buffers {
  const perRoute = RENDER.routeParticlesPerRoute
  const count = routes.length * perRoute
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const prepared = routes.map((route, index) => {
    const speed = particleSpeed(route.heatShare)
    // 亮度乘进顶点颜色：一颗微粒多亮只由它所在的航线决定，不用每帧改
    const color = new THREE.Color(route.color).multiplyScalar(particleBrightness(route.heatShare))
    const phases: number[] = []
    for (let particle = 0; particle < perRoute; particle++) {
      phases.push(particlePhase(particle, perRoute, route.id))
      const offset = colorOffset(index, particle, perRoute)
      colors[offset] = color.r
      colors[offset + 1] = color.g
      colors[offset + 2] = color.b
    }
    return { to: route.to.clone(), speed, phases, id: route.id, baseColor: color }
  })

  const geometry = new THREE.BufferGeometry()
  const positionAttribute = new THREE.BufferAttribute(positions, 3)
  geometry.setAttribute('position', positionAttribute)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  // 点大小是画布像素，不随距离变化；贴图把方块画成圆形的软点（边缘靠不透明度渐隐，所以要 transparent）；
  // 叠加混合、不写深度。微粒的两端分别在主星和星团核心的球体里，被深度测试挡住，所以到头折回时看不到它跳。
  // 不吃雾：微粒是发光体，雾会在全景距离上吃掉一半亮度，冷色主色的最热微粒就过不了辉光门槛（与主星、星团核心一致）
  const material = new THREE.PointsMaterial({
    map: dotTexture,
    size: RENDER.routeParticleSizePx,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  })
  return { geometry, material, positions, positionAttribute, routes: prepared }
}

export class RouteParticles {
  /** 挂在场景上的那一个 Points：位置每帧由 update 改写 */
  readonly points: THREE.Points

  // 圆点贴图：构造时建一次，setRoutes 重建材质时沿用，dispose 时释放
  private readonly dotTexture = createDotTexture()

  private buffers = buildRoutes([], this.dotTexture)
  // 每条航线当前的亮度乘子（下标与 buffers.routes 对齐）：值没变就不改写颜色，
  // 免得稳定帧里每帧都重新上传顶点颜色
  private lastMultipliers: number[] = []

  constructor() {
    this.points = new THREE.Points(this.buffers.geometry, this.buffers.material)
    // 位置每帧改写，包围球不重新算；航线横跨整张星图，本来也不会被裁掉
    this.points.frustumCulled = false
  }

  /** 换一批航线（空数组 = 什么都不画）：释放旧的缓冲区与材质，按新的航线重建 */
  setRoutes(routes: readonly RouteParticleRoute[]): void {
    this.buffers.geometry.dispose()
    this.buffers.material.dispose()
    this.buffers = buildRoutes(routes, this.dotTexture)
    this.points.geometry = this.buffers.geometry
    this.points.material = this.buffers.material
    // 乘子跟着航线重置：新的顶点颜色就是乘子 1 的样子
    this.lastMultipliers = this.buffers.routes.map(() => 1)
  }

  /**
   * 一条航线的亮度乘子（0–1，1 = 原样；搜索筛选时按所在星团的幽灵缩放调，见 StarScene.update）：
   * 只改写该航线各颗微粒的顶点颜色（建航线时算好的基础颜色 × 乘子，直接重写不累乘），不重建缓冲区。
   * 乘子没变时什么都不写；航线不存在（隐藏的星团没有微粒航线）时也什么都不做
   */
  setRouteBrightness(routeId: number, multiplier: number): void {
    const perRoute = RENDER.routeParticlesPerRoute
    const colors = this.buffers.geometry.getAttribute('color') as THREE.BufferAttribute
    for (let index = 0; index < this.buffers.routes.length; index++) {
      const route = this.buffers.routes[index]
      if (route.id !== routeId) continue
      if (this.lastMultipliers[index] === multiplier) return
      this.lastMultipliers[index] = multiplier
      const { r, g, b } = route.baseColor
      for (let particle = 0; particle < perRoute; particle++) {
        colors.setXYZ(colorOffset(index, particle, perRoute) / 3, r * multiplier, g * multiplier, b * multiplier)
      }
      colors.needsUpdate = true
      return
    }
  }

  /**
   * 一条航线的终点跟随（阶段 3）：星团沿航线迁移时，每帧把该航线的终点改写成星团的当前位置——
   * 微粒的位置是「终点 × 进度」，下一帧 update 自然沿着新终点分布，微粒跟着星团滑。
   * 只改 routes 里的 to（向量就地改写，不分配）；航线不存在时什么都不做
   */
  setRouteEndpoint(routeId: number, to: { x: number; y: number; z: number }): void {
    for (const route of this.buffers.routes) {
      if (route.id !== routeId) continue
      route.to.set(to.x, to.y, to.z)
      return
    }
  }

  /** time 是场景时钟（秒）：按它算每颗微粒在航线上的位置 */
  update(time: number): void {
    const { positions, positionAttribute, routes } = this.buffers
    if (routes.length === 0) return
    const perRoute = RENDER.routeParticlesPerRoute
    for (let index = 0; index < routes.length; index++) {
      const route = routes[index]
      for (let particle = 0; particle < perRoute; particle++) {
        const progress = particleProgress(time, route.speed, route.phases[particle])
        const offset = colorOffset(index, particle, perRoute)
        // 起点是原点：位置 = 终点 × 进度
        positions[offset] = route.to.x * progress
        positions[offset + 1] = route.to.y * progress
        positions[offset + 2] = route.to.z * progress
      }
    }
    positionAttribute.needsUpdate = true
  }

  dispose(): void {
    this.buffers.geometry.dispose()
    this.buffers.material.dispose()
    this.dotTexture.dispose()
  }
}
