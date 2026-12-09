import { describe, it, expect } from 'vitest'
import { placeLabels, type LabelCandidate, type LabelPlacement } from '../labelLayout'

const VP = { width: 1000, height: 800 }
const L = (key: string, x: number, y: number, priority: number, forced = false): LabelCandidate =>
  ({ key, x, y, priority, width: 100, height: 20, baseOpacity: 1, forced, highlight: false })
const shown = (r: LabelPlacement[]) => r.filter(p => p.visible).map(p => p.key)

describe('placeLabels', () => {
  it('重叠时优先级高的留下', () => expect(shown(placeLabels([L('a', 100, 100, 1), L('b', 110, 100, 5)], [], VP))).toEqual(['b']))
  it('不重叠的都留下', () => expect(shown(placeLabels([L('a', 100, 100, 1), L('b', 300, 100, 1)], [], VP))).toEqual(['a', 'b']))
  it('forced 的一定显示，即使和别的重叠', () =>
    expect(shown(placeLabels([L('a', 100, 100, 9), L('b', 110, 100, 1, true)], [], VP))).toEqual(['b', 'a']))
  it('让开障碍圆', () => expect(shown(placeLabels([L('a', 100, 100, 1)], [{ x: 140, y: 100, radius: 10 }], VP))).toEqual([]))
  it('屏幕外的不显示', () => {
    const r = placeLabels([L('a', -200, 100, 1), L('b', 5000, 100, 1)], [], VP)
    expect(r.every(p => !p.visible)).toBe(true)
  })
  it('没有候选返回空数组', () => expect(placeLabels([], [], VP)).toEqual([]))
  it('矩形相切也算相交', () => expect(shown(placeLabels([L('a', 100, 100, 1), L('b', 208, 100, 2)], [], VP))).toEqual(['b']))
})
