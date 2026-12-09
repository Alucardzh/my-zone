// 星图布局：把各星团按热度排远近（理想半径）、按固有方向定方位，
// 再用弹簧松弛（向锚点收拢 + 相互推开）消解重叠。
// 全程确定性：同样的输入必然得到同样的结果。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM，不用随机数。

import { LAYOUT } from '../settings'
import { vec3, vecScale, vecNormalize, type Vec3 } from './vec'
import { clusterDirection } from './direction'
import { clusterRadius } from './clusterOrbits'
import { decayHeat } from './heat'

/** 参与布局的星团输入：radius 来自 clusterRadius，heat 是调用方折算后的热度 */
export interface ClusterSpec {
  id: number
  radius: number
  heat: number
  sortOrder: number
  planetCount: number
  visible: boolean
}

/** 一个星团在星图中的落位 */
export interface ClusterPlacement {
  id: number
  position: Vec3
  /** 原点指向该星团的单位向量 */
  direction: Vec3
  /** 按热度排出的名次，0 = 离主星最近 */
  rank: number
  /** 松弛前的理想轨道半径 */
  idealRadius: number
}

/**
 * 按热度降序排名：越热的星团分到越近（越内）的轨道。
 * 并列时 sortOrder 降序、planetCount 降序、id 升序保证确定性。
 * heat 直接按给定值排序——热度折算由调用方完成，本模块不做。
 * 返回新数组，不修改入参。
 */
export function rankClusters(clusters: ClusterSpec[]): ClusterSpec[] {
  const sorted = [...clusters]
  sorted.sort((a, b) => {
    if (b.heat !== a.heat) return b.heat - a.heat
    if (b.sortOrder !== a.sortOrder) return b.sortOrder - a.sortOrder
    if (b.planetCount !== a.planetCount) return b.planetCount - a.planetCount
    return a.id - b.id
  })
  return sorted
}

/** 一轮松弛：把重叠的星团对沿连线推开（按序就地更新），带弹簧时再向各自锚点回收 */
function relaxOnce(pos: Vec3[], radii: number[], anchors: Vec3[], withSpring: boolean): void {
  // 按序就地更新：推开一对后立刻写回，后面的 pair 用更新后的位置
  for (let i = 0; i < pos.length; i++) {
    for (let j = i + 1; j < pos.length; j++) {
      let dx = pos[j].x - pos[i].x, dy = pos[j].y - pos[i].y, dz = pos[j].z - pos[i].z
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const minDist = radii[i] + radii[j] + LAYOUT.mapGap
      if (dist < minDist) {
        if (dist === 0) { dx = 0; dy = 1; dz = 0 }        // 两点重合：连线约定取 (0,1,0)
        else { dx /= dist; dy /= dist; dz /= dist }
        const push = (minDist - dist) / 2 * LAYOUT.relaxPush
        pos[i] = vec3(pos[i].x - dx * push, pos[i].y - dy * push, pos[i].z - dz * push)
        pos[j] = vec3(pos[j].x + dx * push, pos[j].y + dy * push, pos[j].z + dz * push)
      }
    }
  }
  if (withSpring) {
    for (let i = 0; i < pos.length; i++) {
      pos[i] = vec3(pos[i].x + (anchors[i].x - pos[i].x) * LAYOUT.relaxSpring,
                    pos[i].y + (anchors[i].y - pos[i].y) * LAYOUT.relaxSpring,
                    pos[i].z + (anchors[i].z - pos[i].z) * LAYOUT.relaxSpring)
    }
  }
}

/**
 * 布局整张星图：越热的星团离主星越近，第 k 名放在理想半径的固有方向上，
 * 再经弹簧松弛消解重叠。空输入返回 []；输出顺序与 rankClusters 一致；
 * direction 是原点指向该星团的单位向量；visible 不参与任何计算。
 */
export function layoutStarMap(clusters: ClusterSpec[]): ClusterPlacement[] {
  if (clusters.length === 0) {
    return []
  }
  const sorted = rankClusters(clusters)
  // 最小半径：最大的星团 + 主星半径 + 最小间距
  const minRadius = Math.max(...sorted.map(c => c.radius)) + LAYOUT.homeStarRadius + LAYOUT.mapMinMargin
  // 第 k 名（从 0 数）的理想半径：按 √k 稀疏铺开，越往外越疏
  const idealRadii = sorted.map((_, k) => minRadius + LAYOUT.mapRadiusStep * Math.sqrt(k))
  // 锚点 = 该星团的固有方向 × 理想半径；位置初值 = 锚点
  const anchors = sorted.map((c, k) => vecScale(clusterDirection(c.id), idealRadii[k]))
  const radii = sorted.map(c => c.radius)
  const pos = anchors.map(a => vec3(a.x, a.y, a.z))
  for (let i = 0; i < LAYOUT.relaxSpringIterations; i++) relaxOnce(pos, radii, anchors, true)    // 带弹簧
  for (let i = 0; i < LAYOUT.relaxPolishIterations; i++) relaxOnce(pos, radii, anchors, false)  // 只推开
  return sorted.map((c, k) => ({ id: c.id, position: pos[k], direction: vecNormalize(pos[k]), rank: k, idealRadius: idealRadii[k] }))
}

/** 生成 ClusterSpec 的原始输入：一个分类和它里面的星球（只取算半径与热度要用的字段） */
export interface ClusterSpecSource {
  id: number
  sortOrder: number
  visible: boolean
  sites: ReadonlyArray<{ heat: number; heatAt: number | null; sortOrder: number }>
}

/**
 * 由各分类（隐藏的也在内）和它们的星球生成布局输入：radius = clusterRadius(星球数)，
 * heat = 各星球折算到 now 的热度之和（now 是当前时间戳，毫秒），id / sortOrder / visible 原样带过去。
 * 输出顺序与输入一致，不改入参。
 */
export function clusterSpecsFrom(groups: readonly ClusterSpecSource[], now: number): ClusterSpec[] {
  return groups.map(group => ({
    id: group.id,
    radius: clusterRadius(group.sites.length),
    heat: group.sites.reduce((sum, site) => sum + decayHeat(site.heat, site.heatAt, now), 0),
    sortOrder: group.sortOrder,
    planetCount: group.sites.length,
    visible: group.visible
  }))
}

/**
 * 热度占比：heat ÷ maxHeat，钳在 0–1；maxHeat 不大于 0（全都没有热度）时取 0。
 */
export function heatShare(heat: number, maxHeat: number): number {
  if (maxHeat <= 0) return 0
  return Math.min(1, Math.max(0, heat / maxHeat))
}
