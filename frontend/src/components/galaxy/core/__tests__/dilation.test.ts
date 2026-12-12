import { describe, it, expect } from 'vitest'
import { proximity, proximityForView, timeScaleFor, spreadFor, orbitLineOpacityFor, iconOpacityFor, smoothToward } from '../dilation'

describe('proximity', () => {
  it('镜头在 3 倍星团半径以内接近度为 1，12 倍以外为 0', () => {
    expect(proximity(30, 10)).toBe(1)
    expect(proximity(5, 10)).toBe(1)
    expect(proximity(120, 10)).toBe(0)
    expect(proximity(999, 10)).toBe(0)
  })
  it('区间内单调', () => {
    expect(proximity(75, 10)).toBeGreaterThan(proximity(90, 10))
    expect(proximity(90, 10)).toBeGreaterThan(proximity(105, 10))
    expect(proximity(90, 10)).toBeGreaterThan(0)
    expect(proximity(90, 10)).toBeLessThan(1)
  })
  it('星团半径为 0 时不产生 NaN', () => expect(Number.isNaN(proximity(10, 0))).toBe(false))
  it('半径与距离都为 0 时接近度为 0', () => expect(proximity(0, 0)).toBe(0))
})

describe('proximityForView', () => {
  it('横屏（aspect ≥ 1）时与 proximity 相同', () => {
    expect(proximityForView(50, 10, 1.6)).toBe(proximity(50, 10))
  })
  it('竖屏聚焦距离（7.46 倍星团半径）下接近度大于 0.99', () => {
    expect(proximityForView(74.6, 10, 0.462)).toBeGreaterThan(0.99)
  })
  it('竖屏全景距离（35 倍星团半径）下接近度为 0', () => {
    expect(proximityForView(350, 10, 0.462)).toBe(0)
  })
  it('aspect 超过 1 后不再影响结果：aspect 为 2 与为 1 相同', () => {
    expect(proximityForView(50, 10, 2)).toBe(proximityForView(50, 10, 1))
  })
})

describe('各系数', () => {
  it('各系数在两端取规定值', () => {
    expect(timeScaleFor(0)).toBe(1)
    expect(timeScaleFor(1)).toBeCloseTo(0.04)
    expect(spreadFor(0)).toBeCloseTo(0.75)
    expect(spreadFor(1)).toBe(1)
    expect(orbitLineOpacityFor(0)).toBe(0)
    expect(orbitLineOpacityFor(1)).toBeCloseTo(0.22)
    expect(iconOpacityFor(0)).toBeCloseTo(0.5)
    expect(iconOpacityFor(1)).toBe(1)
  })
})

describe('smoothToward', () => {
  it('dt 为 0、负数或 NaN 时保持原值', () => {
    expect(smoothToward(0.2, 1, 0, 0.15)).toBe(0.2)
    expect(smoothToward(0.2, 1, -1, 0.15)).toBe(0.2)
    expect(smoothToward(0.2, 1, NaN, 0.15)).toBe(0.2)
  })
  it('推进一个时间常数后走过约 63.2%', () => {
    expect(smoothToward(1, 0, 0.15, 0.15)).toBeCloseTo(1 / Math.E, 10)
  })
  it('dt 很大时逼近目标且不越界', () => {
    expect(smoothToward(1, 0, 1000, 0.15)).toBeCloseTo(0, 9)
    expect(smoothToward(1, 0, 1000, 0.15)).toBeGreaterThanOrEqual(0)
  })
  it('dt 为 +Infinity 时一帧落到 target', () => expect(smoothToward(0.2, 1, Infinity, 0.15)).toBe(1))
  it('已经在目标上时保持不变', () => expect(smoothToward(1, 1, 0.016, 0.15)).toBe(1))
})
