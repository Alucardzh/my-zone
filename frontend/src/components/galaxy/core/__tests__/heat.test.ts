import { describe, it, expect } from 'vitest'
import { decayHeat, heatAfterClick } from '../heat'

const DAY = 86_400_000

describe('热度折算', () => {
  it('没有时间戳就不衰减', () => {
    expect(decayHeat(5, null, 1_000)).toBe(5)
    expect(decayHeat(5, undefined, 1_000)).toBe(5)
  })
  it('30 天减半，60 天剩四分之一', () => {
    expect(decayHeat(8, 0, 30 * DAY)).toBeCloseTo(4)
    expect(decayHeat(8, 0, 60 * DAY)).toBeCloseTo(2)
  })
  it('时间戳在未来（时钟偏差）时热度不变', () => {
    expect(decayHeat(8, 10 * DAY, 0)).toBe(8)
  })
  it('点击后 = 折算值 + 1', () => {
    expect(heatAfterClick(8, 0, 30 * DAY)).toBeCloseTo(5)
  })
})
