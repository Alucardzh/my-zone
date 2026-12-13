import { describe, it, expect } from 'vitest'
import { shouldEnterCruise, type CruiseBlockers } from '../cruise'

const idle = (_seconds: number): CruiseBlockers => ({
  editMode: false,
  hasSearchQuery: false,
  hasLockedPlanet: false,
  menuOpen: false,
  pointersDown: false,
})

describe('shouldEnterCruise', () => {
  it('无阻塞且闲置满时长 → 进入', () => {
    expect(shouldEnterCruise(60, idle(60), 60)).toBe(true)
  })
  it('时长不足 → 不进入', () => {
    expect(shouldEnterCruise(59.9, idle(60), 60)).toBe(false)
    expect(shouldEnterCruise(0, idle(60), 60)).toBe(false)
  })
  it('任一阻塞 → 不进入（编辑 / 搜索词 / 锁定 / 菜单 / 按住）', () => {
    const cases: Array<[keyof CruiseBlockers]> = [
      ['editMode'],
      ['hasSearchQuery'],
      ['hasLockedPlanet'],
      ['menuOpen'],
      ['pointersDown'],
    ]
    for (const [key] of cases) {
      const blockers = { ...idle(60), [key]: true }
      expect(shouldEnterCruise(60, blockers, 60), key).toBe(false)
    }
  })
  it('闲置时长恰好等于阈值 → 进入', () => {
    expect(shouldEnterCruise(60, idle(60), 60)).toBe(true)
  })
})
