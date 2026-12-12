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

describe('placeLabels 的星团名与自己星团里的星球', () => {
  // 星团名 name 的锚点在 (100, 100)：矩形连边距占 [46, 154] × [86, 114]。
  // 一颗星球公转经过名字的位置，它的障碍圆 (110, 110, 半径 18) 压在这个矩形上
  const name: LabelCandidate = { ...L('cluster:3', 100, 100, 1), ownerClusterId: 3 }
  const ownPlanet = { x: 110, y: 110, radius: 18, ownerClusterId: 3 }
  it('自己星团里的星球不挡自己的星团名', () =>
    expect(shown(placeLabels([name], [ownPlanet], VP))).toEqual(['cluster:3']))
  it('别的星团的星球照旧挡', () =>
    expect(shown(placeLabels([name], [{ ...ownPlanet, ownerClusterId: 4 }], VP))).toEqual([]))
  it('没说属于哪个星团的障碍圆（比如核心）照旧挡', () =>
    expect(shown(placeLabels([name], [{ x: 110, y: 110, radius: 18 }], VP))).toEqual([]))
  it('星球名的避让规则不变：同一颗星球照旧挡星球名', () => {
    expect(shown(placeLabels([L('planet:7', 100, 100, 1)], [ownPlanet], VP))).toEqual([])
  })
  it('同一个星团名照旧被 HUD 面板挡住', () =>
    expect(shown(placeLabels([name], [{ left: 50, top: 90, right: 150, bottom: 130 }], VP))).toEqual([]))
  it('同一个星团名照旧被已放置的标注挡住', () => {
    // 这条放得下（右边离障碍圆的圆心 20 像素，超过半径 18），占 [−18, 90] × [86, 114]，压住了星团名
    const placed = L('planet:9', 36, 100, 5)
    expect(shown(placeLabels([placed], [ownPlanet], VP))).toEqual(['planet:9'])
    expect(shown(placeLabels([placed, name], [ownPlanet], VP))).toEqual(['planet:9'])
  })
  it('只放行带同一个 ownerClusterId 的那一颗，其余障碍照算', () => {
    // 正下方 40 像素处还有一颗别的星团的星球（圆的边缘伸到矩形里）：星团名照样让位
    expect(shown(placeLabels([name], [ownPlanet, { x: 100, y: 150, radius: 40 }], VP))).toEqual([])
    expect(shown(placeLabels([name], [ownPlanet, { x: 100, y: 150, radius: 12 }], VP))).toEqual(['cluster:3'])
  })
})
