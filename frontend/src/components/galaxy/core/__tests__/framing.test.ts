import { describe, it, expect } from 'vitest'
import { CAMERA } from '../../settings'
import { cameraReachFor, focusDistanceFor, horizontalFov, overviewDistanceFor } from '../framing'
import { proximityForView } from '../dilation'

const FOV = (CAMERA.fov * Math.PI) / 180

describe('horizontalFov', () => {
  it('正方形画面（宽高比 1）时等于垂直视场角；画面越宽水平视场角越大，越窄越小', () => {
    expect(horizontalFov(FOV, 1)).toBeCloseTo(FOV, 12)
    expect(horizontalFov(FOV, 1.6)).toBeGreaterThan(FOV)
    expect(horizontalFov(FOV, 0.6)).toBeLessThan(FOV)
  })
})

describe('overviewDistanceFor（全景距离）', () => {
  // 控制者在浏览器里量到：1280 × 800 是 236.03、400 × 860 是 477.5、600 × 1000 是 374.5。
  // 按公式反推，那时全图包围球半径约 86.03，这里取 86.025
  const MAP_RADIUS = 86.025

  it('钉住控制者量到的三个数', () => {
    expect(overviewDistanceFor(MAP_RADIUS, FOV, 1280 / 800)).toBeCloseTo(236.03, 1)
    expect(overviewDistanceFor(MAP_RADIUS, FOV, 400 / 860)).toBeCloseTo(477.5, 1)
    expect(overviewDistanceFor(MAP_RADIUS, FOV, 600 / 1000)).toBeCloseTo(374.5, 1)
  })

  it('宽高比 0.3–3 下全图包围球都落在视场内，并且恰好留着一圈 overviewPadding', () => {
    for (let aspect = 0.3; aspect <= 3 + 1e-9; aspect += 0.01) {
      const distance = overviewDistanceFor(10, FOV, aspect)
      expect(distance).toBeGreaterThan(10)
      // 镜头在包围球的轴心上：包围球占的锥的半角是 asin(半径 ÷ 距离)，它要不超过两个视场角的一半
      const halfAngle = Math.asin(10 / distance)
      expect(halfAngle).toBeLessThanOrEqual(FOV / 2)
      expect(halfAngle).toBeLessThanOrEqual(horizontalFov(FOV, aspect) / 2)
      // 占满的是较小的那个视场角：sin(半角) = sin(较小视场角 ÷ 2) ÷ overviewPadding
      const smallerHalf = Math.min(FOV, horizontalFov(FOV, aspect)) / 2
      expect(Math.sin(halfAngle)).toBeCloseTo(Math.sin(smallerHalf) / CAMERA.overviewPadding, 12)
    }
  })

  it('横屏时由垂直视场角定（与宽高比无关），竖屏时由水平视场角定，画面越窄退得越远', () => {
    expect(overviewDistanceFor(50, FOV, 1.6)).toBe(overviewDistanceFor(50, FOV, 3))
    expect(overviewDistanceFor(50, FOV, 0.5)).toBeGreaterThan(overviewDistanceFor(50, FOV, 0.8))
    expect(overviewDistanceFor(50, FOV, 0.8)).toBeGreaterThan(overviewDistanceFor(50, FOV, 1.6))
  })
})

describe('focusDistanceFor（聚焦距离）', () => {
  // 两个倍数与 dilation.ts 的注释、dilation 的测试里引用的是同一组
  it('横屏约 3.45 倍星团半径，竖屏（宽高比 0.462）约 7.46 倍', () => {
    expect(focusDistanceFor(10, FOV, 1.6) / 10).toBeCloseTo(3.45, 2)
    expect(focusDistanceFor(10, FOV, 0.462) / 10).toBeCloseTo(7.46, 1)
  })

  it('按聚焦距离贴过去时接近度大于 0.99，对所有宽高比成立（竖屏退得更远，proximityForView 按宽高比折算后抵消）', () => {
    for (let aspect = 0.1; aspect <= 5 + 1e-9; aspect += 0.01) {
      expect(proximityForView(focusDistanceFor(10, FOV, aspect), 10, aspect)).toBeGreaterThan(0.99)
    }
  })
})

describe('cameraReachFor（镜头够得到的距离）', () => {
  it('全景距离 × maxDistanceFactor + 包围球半径 × targetLimit', () => {
    const reach = cameraReachFor({ overviewDistance: 236, mapRadius: 86 })
    expect(reach).toBeCloseTo(236 * CAMERA.maxDistanceFactor + 86 * CAMERA.targetLimit, 12)
    expect(reach).toBeCloseTo(489.4, 1)
  })
})
