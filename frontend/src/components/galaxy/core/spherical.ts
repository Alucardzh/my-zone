// 球坐标：轨道镜头的方位角/极角与方向向量的互转。
// 极角（polar）从 +Y（正上方）量起：0 = 正上方，π/2 = 水平，π = 正下方。
// 镜头位置 = 目标点 + 距离 × (sin p·cos a, cos p, sin p·sin a)。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { vec3, type Vec3 } from './vec'
import { CAMERA } from '../settings'

/** 球坐标角：azimuth 方位角（绕 +Y，弧度）、polar 极角（从 +Y 量起，弧度） */
export interface Spherical {
  azimuth: number
  polar: number
}

/**
 * 单位方向向量 → 球坐标。
 * polar = acos(n.y)、azimuth = atan2(n.z, n.x)；零向量约定返回 (0, 0)。
 */
export function sphericalFromDirection(dir: Vec3): Spherical {
  const length = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z)
  if (length === 0) {
    return { azimuth: 0, polar: 0 }
  }
  const n = vec3(dir.x / length, dir.y / length, dir.z / length)
  return {
    azimuth: Math.atan2(n.z, n.x),
    polar: Math.acos(Math.min(1, Math.max(-1, n.y))),
  }
}

/** 球坐标 → 单位方向向量（与 sphericalFromDirection 互逆） */
export function directionFromSpherical(s: Spherical): Vec3 {
  const sinPolar = Math.sin(s.polar)
  return vec3(sinPolar * Math.cos(s.azimuth), Math.cos(s.polar), sinPolar * Math.sin(s.azimuth))
}

/**
 * 角度差 to − from 的最短表示，落在 (−π, π]。
 * 用 atan2(sin Δ, cos Δ) 而不是取模：恰好相差 π 时取模会得到 −π，
 * 而这里得到 +π，避免镜头绕远路。
 */
export function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

/** 极角钳制到 CAMERA.polarMinDeg–polarMaxDeg（度 → 弧度换算后） */
export function clampPolar(polar: number): number {
  const min = (CAMERA.polarMinDeg * Math.PI) / 180
  const max = (CAMERA.polarMaxDeg * Math.PI) / 180
  return Math.min(max, Math.max(min, polar))
}

// up′ 的长度不超过这个值时，direction 已经竖直（与 +Y 共线），「朝 +Y」没有唯一的方向。
// 只用来吸收浮点误差，不是可调数值
const UP_EPSILON = 1e-6

/**
 * 把单位向量 direction 在「经过它和 +Y 的大圆」上朝 +Y 转 angleRad（弧度）。
 * direction 竖直时经过它和 +Y 的大圆不唯一，改用 (1, 0, 0) 代替「指向 +Y 一侧」的那一半，转完仍在单位球面上。
 * 返回新向量（长度与入参相同），不修改入参。
 */
export function offsetDirection(direction: Vec3, angleRad: number): Vec3 {
  // up′ = +Y 去掉沿 direction 的分量：与 direction 垂直、指向 +Y 一侧，大圆就由这两个向量张成
  const alongDirection = direction.y
  let upX = -direction.x * alongDirection
  let upY = 1 - direction.y * alongDirection
  let upZ = -direction.z * alongDirection
  const upLength = Math.sqrt(upX * upX + upY * upY + upZ * upZ)
  if (upLength > UP_EPSILON) {
    upX /= upLength
    upY /= upLength
    upZ /= upLength
  } else {
    upX = 1
    upY = 0
    upZ = 0
  }
  const cos = Math.cos(angleRad)
  const sin = Math.sin(angleRad)
  return vec3(
    direction.x * cos + upX * sin,
    direction.y * cos + upY * sin,
    direction.z * cos + upZ * sin
  )
}
