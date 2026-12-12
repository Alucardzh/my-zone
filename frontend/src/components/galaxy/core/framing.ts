// 取景公式：全景距离、聚焦距离、镜头够得到的距离。
// 三个都是纯算术，原先长在 StarScene 里；抽出来才测得到（见 __tests__/framing.test.ts），
// core 里靠手抄中间值对齐的地方（背景缩放的测试）也改用这里的函数。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { CAMERA } from '../settings'
import type { CameraRigBounds } from './cameraRig'

/** 画面宽高比为 aspect 时，垂直视场角 fovVRad（弧度）对应的水平视场角（弧度） */
export function horizontalFov(fovVRad: number, aspect: number): number {
  return 2 * Math.atan(Math.tan(fovVRad / 2) * aspect)
}

/**
 * 全景距离（世界单位）：镜头离星图中心这么远时，半径 mapRadius 的全图包围球恰好占满较小的那个视场角
 * （横屏是垂直的、竖屏是水平的），再留一圈 overviewPadding。
 */
export function overviewDistanceFor(mapRadius: number, fovVRad: number, aspect: number): number {
  const fovH = horizontalFov(fovVRad, aspect)
  return (mapRadius / Math.sin(Math.min(fovVRad, fovH) / 2)) * CAMERA.overviewPadding
}

/**
 * 聚焦某个星团时的镜头距离（公式值，没按镜头能到的范围钳制）：星团（半径 clusterRadius）占满视口较短一边的 focusFill。
 * 竖屏时水平视场角更小，镜头离得更远（横屏约 3.45 倍星团半径，竖屏约 7.46 倍）；
 * dilation 的 proximityForView 按宽高比折算镜头距离，正好抵消这一段（见 __tests__/framing.test.ts）。
 */
export function focusDistanceFor(clusterRadius: number, fovVRad: number, aspect: number): number {
  const fovH = horizontalFov(fovVRad, aspect)
  return clusterRadius / (CAMERA.focusFill * Math.min(Math.tan(fovVRad / 2), Math.tan(fovH / 2)))
}

/**
 * 镜头离星图中心最远够得到的距离（世界单位）：停在全景的最远处（全景距离 × maxDistanceFactor），
 * 目标点又挪到最远（包围球半径 × targetLimit）。背景按它放大（见 backgroundScale.ts）——最近的一层星空要放在这之外。
 */
export function cameraReachFor(bounds: CameraRigBounds): number {
  return bounds.overviewDistance * CAMERA.maxDistanceFactor + bounds.mapRadius * CAMERA.targetLimit
}
