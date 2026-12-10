import { describe, it, expect } from 'vitest'
import { labelKey, parseLabelKey, placeLabels, type LabelCandidate, type LabelPlacement } from '../labelLayout'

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

describe('labelKey / parseLabelKey', () => {
  it('labelKey 生成「种类:id」', () => {
    expect(labelKey('cluster', 3)).toBe('cluster:3')
    expect(labelKey('planet', 12)).toBe('planet:12')
  })

  it('parseLabelKey 取回 key 指向的目标', () => {
    expect(parseLabelKey('cluster:3')).toEqual({ kind: 'cluster', id: 3 })
    expect(parseLabelKey('planet:12')).toEqual({ kind: 'planet', id: 12 })
  })

  it('labelKey 生成的 key 都能原样解析回去', () => {
    for (const kind of ['cluster', 'planet'] as const) {
      for (const id of [1, 7, 12345, Number.MAX_SAFE_INTEGER]) {
        expect(parseLabelKey(labelKey(kind, id))).toEqual({ kind, id })
      }
    }
  })

  it('段数不是 2 的返回 null', () => {
    for (const key of ['', 'cluster', 'cluster:3:4', 'cluster:3:', ':3:4', '::', 'cluster:', ':']) {
      expect(parseLabelKey(key)).toBeNull()
    }
  })

  it('种类不是 cluster / planet 的返回 null', () => {
    for (const key of ['star:3', 'Cluster:3', 'PLANET:3', 'planets:3', 'clusters:3', ':3', ' cluster:3']) {
      expect(parseLabelKey(key)).toBeNull()
    }
  })

  it('id 不是正整数的返回 null', () => {
    for (const key of [
      'cluster:0',
      'planet:-1',
      'planet:1.5',
      'planet:abc',
      'planet:1e3',
      'planet:0x10',
      'planet:NaN',
      'planet:Infinity',
      'planet: 3',
      'planet:+3',
      'planet:3 ',
      'planet:03'
    ]) {
      expect(parseLabelKey(key)).toBeNull()
    }
  })

  it('id 超出安全整数范围的返回 null', () => {
    // 这两个数取整后会变成别的 id，不能当成「另一个目标」返回
    expect(parseLabelKey('planet:9007199254740993')).toBeNull()
    expect(parseLabelKey('cluster:99999999999999999999')).toBeNull()
  })
})

describe('placeLabels 的矩形障碍（盖在标注上面的 HUD 面板）', () => {
  // L 的标注矩形是 100 × 20，四周再外扩 4 像素：中心在 (x, y) 时占 [x − 54, x + 54] × [y − 14, y + 14]
  const panel = { left: 150, top: 90, right: 260, bottom: 130 }
  it('挡住与它相交的标注', () => expect(shown(placeLabels([L('a', 200, 100, 1)], [panel], VP))).toEqual([]))
  it('相切也算相交：标注的左边恰好贴着面板的右边', () => {
    expect(shown(placeLabels([L('a', 314, 100, 1)], [panel], VP))).toEqual([])
    // 再离开 0.01 像素就不相交了
    expect(shown(placeLabels([L('a', 314.01, 100, 1)], [panel], VP))).toEqual(['a'])
  })
  it('不相交的不挡', () => {
    expect(shown(placeLabels([L('a', 420, 100, 1)], [panel], VP))).toEqual(['a'])
    expect(shown(placeLabels([L('a', 200, 300, 1)], [panel], VP))).toEqual(['a'])
  })
  it('forced 的不被挡', () => expect(shown(placeLabels([L('a', 200, 100, 1, true)], [panel], VP))).toEqual(['a']))
  it('圆与矩形可以混着给', () =>
    expect(shown(placeLabels([L('a', 500, 100, 1), L('b', 200, 100, 1), L('c', 700, 100, 1)], [{ x: 500, y: 100, radius: 10 }, panel], VP))).toEqual(['c']))
})
