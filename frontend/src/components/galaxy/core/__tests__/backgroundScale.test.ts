import { describe, it, expect } from 'vitest'
import { RENDER } from '../../settings'
import { backgroundScaleFor } from '../backgroundScale'
import { cameraReachFor } from '../framing'

describe('backgroundScaleFor', () => {
  it('镜头够得到的距离（连同余量）不超过最近一层的半径时不放大', () => {
    expect(backgroundScaleFor(400, 520, 1.2)).toBe(1)
    expect(backgroundScaleFor(0, 520, 1.2)).toBe(1)
    expect(backgroundScaleFor(-10, 520, 1.2)).toBe(1)
  })
  it('恰好等于最近一层的半径时也不放大', () => {
    expect(backgroundScaleFor(500, 600, 1.2)).toBe(1)
  })
  it('超过了就按比值放大：放大之后最近一层的半径恰好是「够得到的距离 × 余量」', () => {
    const scale = backgroundScaleFor(700, 520, 1.2)
    expect(scale).toBeCloseTo((700 * 1.2) / 520, 12)
    expect(520 * scale).toBeCloseTo(700 * 1.2, 12)
  })
  it('放大倍数不小于 1，并随镜头够得到的距离增大', () => {
    expect(backgroundScaleFor(600, 520, 1.2)).toBeGreaterThan(1)
    expect(backgroundScaleFor(900, 520, 1.2)).toBeGreaterThan(backgroundScaleFor(700, 520, 1.2))
  })
  it('余量越大放大得越多', () => {
    expect(backgroundScaleFor(700, 520, 1.5)).toBeGreaterThan(backgroundScaleFor(700, 520, 1.2))
  })
  it('最近一层的半径不大于 0 时返回 1，不让除零算出无穷大', () => {
    expect(backgroundScaleFor(700, 0, 1.2)).toBe(1)
    expect(backgroundScaleFor(700, -5, 1.2)).toBe(1)
  })
  it('默认数据（镜头最远离星图中心约 490）下只略微放大，第一层仍在镜头够不着的地方', () => {
    // 全景距离约 236、包围球半径约 86 是控制者在默认数据上量到的
    const reach = cameraReachFor({ overviewDistance: 236, mapRadius: 86 })
    const scale = backgroundScaleFor(reach, RENDER.starLayerRadii[0], RENDER.backgroundReachMargin)
    expect(scale).toBeGreaterThan(1)
    expect(scale).toBeLessThan(1.2)
    expect(RENDER.starLayerRadii[0] * scale).toBeGreaterThanOrEqual(reach * RENDER.backgroundReachMargin - 1e-9)
  })
})
