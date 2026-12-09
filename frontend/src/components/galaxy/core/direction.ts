// 星团固有方向：由星团 id 确定性地生成一个单位向量，
// 作为该星团在星图中的天生方位——只由 id 决定，与热度无关。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM，不用随机数。

import { vec3, type Vec3 } from './vec'
import { hashUnit } from './hash'

/**
 * id → 球面上的方向（单位向量）：
 * y = 2 × hashUnit(id, 1) − 1（把 [0,1) 拉伸到 [-1,1)），
 * φ = 2π × hashUnit(id, 2)，r = √(1 − y²)，
 * 返回 (r·cosφ, y, r·sinφ)。同一个 id 的结果永远相同。
 */
export function clusterDirection(id: number): Vec3 {
  const y = 2 * hashUnit(id, 1) - 1
  const phi = 2 * Math.PI * hashUnit(id, 2)
  const r = Math.sqrt(1 - y * y)
  return vec3(r * Math.cos(phi), y, r * Math.sin(phi))
}
