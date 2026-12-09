import { describe, it, expect } from 'vitest'
import { decayHeat, heatAfterClick, parseHeatAt } from '../heat'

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

describe('parseHeatAt', () => {
  it('带时区的时间戳按原样解析', () => expect(parseHeatAt('2026-12-08T00:00:00Z')).toBe(Date.UTC(2026, 11, 8)))
  it('不带时区的时间戳按 UTC 解析（兜底行为；后端正常返回的是带 +08:00 的时间戳）', () => expect(parseHeatAt('2026-12-08T00:00:00')).toBe(Date.UTC(2026, 11, 8)))
  it('解析不出来的字符串返回 null，不让 NaN 流进热度折算', () => expect(parseHeatAt('not-a-date')).toBeNull())
  it('空值返回 null', () => {
    expect(parseHeatAt(null)).toBeNull()
    expect(parseHeatAt(undefined)).toBeNull()
  })
  it('后端的真实格式（6 位小数秒 + 时区偏移）能正确解析', () => {
    expect(parseHeatAt('2026-12-09T10:52:07.722704+08:00')).toBe(Date.UTC(2026, 12 - 1, 9, 2, 52, 7, 722))
  })
})
