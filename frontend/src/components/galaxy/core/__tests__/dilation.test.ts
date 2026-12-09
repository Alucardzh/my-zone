import { describe, it, expect } from 'vitest'
import { proximity, timeScaleFor, spreadFor, orbitLineOpacityFor, iconOpacityFor } from '../dilation'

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
