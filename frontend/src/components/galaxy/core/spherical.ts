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
