// 平面布局纯函数（阶段 4，设计 §5.13）：立体落位 → 平面位置。
// 规则：每个星团保留立体时的方位角与离主星的距离，只是高度归零（空间记忆延续——
// 左上方的星团摊平后还在左上方）；立体时上下叠着、摊平后会重叠的星团在平面内松弛推开。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { vec3, type Vec3 } from './vec'
import { LAYOUT } from '../settings'
import type { ClusterPlacement } from './starMapLayout'

/** 落位 + 星团半径（调用方从 ClusterSpec 拿——ClusterPlacement 本身不带半径） */
export type FlatLayoutInput = ClusterPlacement & { radius: number }

// 平面内松弛的参数：与立体布局的松弛同一思路（迭代推开 + 向锚点回收），
// 但锚点就是各自的平面投影（不许被别人推走太远——空间记忆）
const FLAT_RELAX_SPRING_ITERATIONS = 60
const FLAT_RELAX_POLISH_ITERATIONS = 30
const FLAT_RELAX_SPRING = 0.06

/**
 * 一轮平面内松弛：重叠对沿连线推开（按序就地更新），同时向自己的平面投影锚点回收一点
 * （回收防止「推 A 的时候 B 被带得远离自己的方位角」——位移有界的关键）。
 */
function relaxFlatOnce(pos: Vec3[], radii: number[], anchors: Vec3[]): void {
  for (let i = 0; i < pos.length; i++) {
    for (let j = i + 1; j < pos.length; j++) {
      let dx = pos[j].x - pos[i].x
      let dz = pos[j].z - pos[i].z
      const dist = Math.sqrt(dx * dx + dz * dz)
      const minDist = radii[i] + radii[j] + LAYOUT.mapGap
      if (dist >= minDist) continue
      if (dist < 1e-6) {
        // 平面内重合：约定沿 x 推开
        dx = 1
        dz = 0
      }
      const push = (minDist - Math.sqrt(dx * dx + dz * dz)) * 0.5
      const nx = dx / (Math.sqrt(dx * dx + dz * dz) || 1)
      const nz = dz / (Math.sqrt(dx * dx + dz * dz) || 1)
      pos[i] = vec3(pos[i].x - nx * push, 0, pos[i].z - nz * push)
      pos[j] = vec3(pos[j].x + nx * push, 0, pos[j].z + nz * push)
    }
  }
  // 向锚点回收：位置不漂离自己的方位角太远
  for (let i = 0; i < pos.length; i++) {
    pos[i] = vec3(
      pos[i].x + (anchors[i].x - pos[i].x) * FLAT_RELAX_SPRING,
      0,
      pos[i].z + (anchors[i].z - pos[i].z) * FLAT_RELAX_SPRING
    )
  }
}

/**
 * 立体落位 → 平面位置：方位角与水平距离保持、高度归零，然后平面内松弛推开
 * （只有摊平后会重叠的星团才会被移动；本就在水平方向分开的星团原位不动）。
 * 返回 id → 平面位置；输入顺序与数量任意。
 */
export function flatPositions(placements: readonly FlatLayoutInput[]): Map<number, Vec3> {
  const result = new Map<number, Vec3>()
  if (placements.length === 0) return result

  // 第一步：高度归零（锚点 = 各自的平面投影）
  const anchors: Vec3[] = []
  const radii: number[] = []
  const ids: number[] = []
  for (const p of placements) {
    anchors.push(vec3(p.position.x, 0, p.position.z))
    radii.push(p.radius)
    ids.push(p.id)
  }
  const pos = anchors.map(a => vec3(a.x, 0, a.z))
  // 第二步：平面内松弛推开（先强推开、后轻回收，位移有界）
  for (let i = 0; i < FLAT_RELAX_SPRING_ITERATIONS; i++) relaxFlatOnce(pos, radii, anchors)
  for (let i = 0; i < FLAT_RELAX_POLISH_ITERATIONS; i++) relaxFlatOnce(pos, radii, anchors)

  for (let i = 0; i < ids.length; i++) {
    result.set(ids[i], pos[i])
  }
  return result
}
