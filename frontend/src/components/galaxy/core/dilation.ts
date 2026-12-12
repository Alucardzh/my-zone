// 时间膨胀：镜头越接近某个星团，该星团附近的时间流速越慢、
// 展开程度与图标越清晰。p（接近度 0–1）是唯一的输入：
// 0 = 远离（默认状态），1 = 贴近（该星团的「局部现在」）。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { DILATION, LAYOUT } from '../settings'

/** 平滑阶梯：edge0 前恒为 0，edge1 后恒为 1，之间按 3t² − 2t³ 平滑过渡 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * 接近度：镜头距离 ÷ 星团半径 ≤ DILATION.nearRadii 时为 1，
 * ≥ DILATION.farRadii 时为 0，之间用 smoothstep 过渡。
 * 星团半径 ≤ 0 时直接返回 0（半径 0 意味着没有可接近的星团，避免除零出 NaN）。
 */
export function proximity(cameraDistance: number, clusterRadius: number): number {
  if (clusterRadius <= 0) {
    return 0
  }
  return 1 - smoothstep(DILATION.nearRadii, DILATION.farRadii, cameraDistance / clusterRadius)
}

/**
 * 按画面的宽高比折算镜头距离后再算接近度。场景里一律用它，aspect 取画布宽 ÷ 高。
 *
 * 聚焦距离是按较小的那个视场角算的（星团要占满视口较短的一边）：竖屏时水平视场角更小，
 * 镜头就得离星团更远——宽高比 0.46 的手机竖屏约 7.5 倍星团半径，横屏是 3.45 倍。
 * 直接拿这个距离算的话竖屏聚焦后接近度只有约 0.5，几乎没有时间膨胀。
 * 距离乘上 min(1, aspect) 之后，同一个星团横屏、竖屏聚焦到的接近度一致；
 * 横屏（aspect ≥ 1）时它与 proximity 相同。
 */
export function proximityForView(cameraDistance: number, clusterRadius: number, aspect: number): number {
  return proximity(cameraDistance * Math.min(1, aspect), clusterRadius)
}

/** 时间流速：远离时 1（原速），贴近时降到 DILATION.nearTimeScale（近乎静止） */
export function timeScaleFor(p: number): number {
  return 1 + (DILATION.nearTimeScale - 1) * p
}

/** 星团展开程度：远离时收拢为 LAYOUT.spreadFar，贴近时完全展开为 1 */
export function spreadFor(p: number): number {
  return LAYOUT.spreadFar + (1 - LAYOUT.spreadFar) * p
}

/** 轨道线不透明度：远离时隐藏（0），贴近时显现到 DILATION.orbitLineNear */
export function orbitLineOpacityFor(p: number): number {
  return DILATION.orbitLineNear * p
}

/** 星球图标不透明度：远离时隐约可见（DILATION.iconFar），贴近时完全实色（1） */
export function iconOpacityFor(p: number): number {
  return DILATION.iconFar + (DILATION.iconNear - DILATION.iconFar) * p
}

/**
 * 指数平滑推进一步：current 向 target 逼近，tauSeconds 是时间常数（秒）。
 * 每帧调一次的话逼近快慢与帧率无关。
 * dt ≤ 0 或为 NaN 时原样返回 current；dt 很大（含 +Infinity）时一帧落到 target
 */
export function smoothToward(current: number, target: number, dt: number, tauSeconds: number): number {
  if (!(dt > 0)) return current
  return current + (target - current) * (1 - Math.exp(-dt / tauSeconds))
}
