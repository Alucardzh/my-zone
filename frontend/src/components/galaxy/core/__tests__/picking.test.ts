import { describe, it, expect } from 'vitest'
import { pickAt, pickDropTarget, orbitDiscRadius, planetMinHitRadius, resolveClick, silhouetteRadius, type PlanetScreen, type ClusterScreen, type PressedTarget } from '../picking'

const P = (id: number, x: number, y: number, radius = 6, depth = 50): PlanetScreen => ({ id, x, y, radius, depth })
const C = (id: number, x: number, y: number, radius: number, depth = 100): ClusterScreen => ({ id, x, y, radius, depth })

describe('pickAt', () => {
  it('没给 minRadius 的星球按缺省下限 planetMinPx（16 像素）判命中：14 像素处命中、18 像素处不命中', () => {
    expect(pickAt(14, 0, [P(1, 0, 0, 2)], [])).toEqual({ kind: 'planet', id: 1 })
    expect(pickAt(18, 0, [P(1, 0, 0, 2)], [])).toBeNull()
  })
  it('多个命中时取离指针最近的', () =>
    expect(pickAt(10, 0, [P(1, 0, 0), P(2, 12, 0)], [])).toEqual({ kind: 'planet', id: 2 }))
  it('屏幕距离并列时取更靠前的', () =>
    expect(pickAt(6, 0, [P(1, 0, 0, 6, 80), P(2, 12, 0, 6, 30)], [])).toEqual({ kind: 'planet', id: 2 }))
  it('落在星团轨道盘内算点中星团', () =>
    expect(pickAt(60, 0, [], [C(3, 0, 0, 80)])).toEqual({ kind: 'cluster', id: 3 }))
  it('星团核心 20 像素内的空白也算点中星团', () => {
    expect(pickAt(19, 0, [], [C(3, 0, 0, 2)])).toEqual({ kind: 'cluster', id: 3 })
    expect(pickAt(20, 0, [], [C(3, 0, 0, 2)])).toEqual({ kind: 'cluster', id: 3 })
  })
  it('指针在轨道盘内、离核心 20 像素外，但按在星球的可点半径里：点中星球（没有这颗星球时点中的是星团）', () => {
    expect(pickAt(30, 0, [P(7, 20, 0)], [C(3, 0, 0, 80)])).toEqual({ kind: 'planet', id: 7 })
    expect(pickAt(30, 0, [], [C(3, 0, 0, 80)])).toEqual({ kind: 'cluster', id: 3 })
  })
  it('带 minRadius 的星球按它当下限：命中半径 = max(渲染半径 × 系数 + 余量, minRadius)', () => {
    // 3.86 × 1.25 + 4 = 8.825，大于下限 8：8 处命中、9 处不命中（下限仍是缺省的 16 的话 9 处也命中）
    const planet = { ...P(1, 0, 0, 3.86), minRadius: 8 }
    expect(pickAt(8, 0, [planet], [])).toEqual({ kind: 'planet', id: 1 })
    expect(pickAt(9, 0, [planet], [])).toBeNull()
  })
  it('星球与星团核心都命中时取离指针近的：核心更近，点中星团', () =>
    expect(pickAt(4, 0, [P(7, 10, 0)], [C(3, 0, 0, 80)])).toEqual({ kind: 'cluster', id: 3 }))
  it('星球与星团核心都命中时取离指针近的：星球更近，点中星球', () =>
    expect(pickAt(8, 0, [P(7, 10, 0)], [C(3, 0, 0, 80)])).toEqual({ kind: 'planet', id: 7 }))
  it('星球与星团核心离指针一样近：星球优先（它画在核心前面）', () =>
    expect(pickAt(5, 0, [P(7, 10, 0)], [C(3, 0, 0, 80)])).toEqual({ kind: 'planet', id: 7 }))
  it('什么都没点中返回 null', () => expect(pickAt(500, 500, [P(1, 0, 0)], [C(3, 0, 0, 80)])).toBeNull())
})

describe('resolveClick', () => {
  it('指针没动、目标没动：等于按下时的目标', () => {
    const pressed = { pick: { kind: 'planet', id: 1 }, pointer: { x: 100, y: 100 }, object: { x: 100, y: 100 } } as PressedTarget
    expect(resolveClick(pressed, { x: 103, y: 102 }, { x: 101, y: 100 })).toEqual({ kind: 'planet', id: 1 })
  })
  it('偏离目标中心按下、原地松开：算点击（指针位移按按下位置算，不是按目标中心）', () => {
    const pressed = { pick: { kind: 'planet', id: 1 }, pointer: { x: 112, y: 100 }, object: { x: 100, y: 100 } } as PressedTarget
    expect(resolveClick(pressed, { x: 112, y: 100 }, { x: 100, y: 100 })).toEqual({ kind: 'planet', id: 1 })
  })
  it('指针移动超过阈值：作废', () =>
    expect(resolveClick({ pick: { kind: 'planet', id: 1 }, pointer: { x: 100, y: 100 }, object: { x: 100, y: 100 } }, { x: 110, y: 100 }, { x: 100, y: 100 })).toBeNull())
  it('目标自己移走了：作废，不会点错', () =>
    expect(resolveClick({ pick: { kind: 'planet', id: 1 }, pointer: { x: 100, y: 100 }, object: { x: 100, y: 100 } }, { x: 101, y: 100 }, { x: 130, y: 100 })).toBeNull())
  it('没有按下记录或目标已不存在：null', () => {
    expect(resolveClick(null, { x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull()
    expect(resolveClick({ pick: { kind: 'planet', id: 1 }, pointer: { x: 0, y: 0 }, object: { x: 0, y: 0 } }, { x: 0, y: 0 }, null)).toBeNull()
  })
})

describe('planetMinHitRadius', () => {
  it('随接近度从 planetMinFarPx（远离）过渡到 planetMinPx（贴近）', () => {
    expect(planetMinHitRadius(0)).toBe(8)
    expect(planetMinHitRadius(0.5)).toBe(12)
    expect(planetMinHitRadius(1)).toBe(16)
  })
  it('接近度越界按 0 / 1 算', () => {
    expect(planetMinHitRadius(-1)).toBe(8)
    expect(planetMinHitRadius(2)).toBe(16)
  })
})

describe('silhouetteRadius', () => {
  it('球面比球心更靠近镜头：轮廓比「半径 × 球心处的每单位像素数」略大', () => {
    // 镜头离球心 4 个单位，画面高 800、垂直视场角 45°：半径 × 每单位像素数是 362.13 像素，可见轮廓是 390.64 像素
    const pixelsPerUnit = 400 / Math.tan(Math.PI / 8) / 4
    expect(silhouetteRadius(1.5, 4, pixelsPerUnit)).toBeCloseTo(390.64, 2)
    expect(silhouetteRadius(1.5, 4, pixelsPerUnit)).toBeGreaterThan(1.5 * pixelsPerUnit)
  })
  it('镜头在球里或球面上：球占满视野，返回 Infinity', () => {
    expect(silhouetteRadius(1.5, 1.5, 100)).toBe(Infinity)
    expect(silhouetteRadius(1.5, 1, 100)).toBe(Infinity)
  })
  it('球很远时近似「半径 × 每单位像素数」，仍然略大', () => {
    expect(silhouetteRadius(1, 1000, 1)).toBeCloseTo(1, 5)
    expect(silhouetteRadius(1, 1000, 1)).toBeGreaterThan(1)
  })
})

describe('orbitDiscRadius', () => {
  it('采样点被投影到画面外很远：取封顶值', () => expect(orbitDiscRadius(5000, 188.36, 184)).toBe(188.36))
  it('核心的可见轮廓比封顶值还大：取轮廓', () => expect(orbitDiscRadius(5000, 188.36, 390.64)).toBe(390.64))
  it('采样点的最大距离最小：取它（还没到封顶值，轮廓也更小）', () => expect(orbitDiscRadius(70, 188.36, 27)).toBe(70))
  it('核心的轮廓介于采样点的最大距离与封顶值之间：取轮廓', () => expect(orbitDiscRadius(70, 188.36, 90)).toBe(90))
  it('镜头在核心里：轮廓是 Infinity，结果也是 Infinity', () => expect(orbitDiscRadius(0, 188.36, Infinity)).toBe(Infinity))
})

describe('pickDropTarget', () => {
  const at = { x: 0, y: 0 }
  it('被拖星球自己所在的星团不算，即使它离指针最近', () =>
    expect(pickDropTarget(at, [C(1, 20, 0, 5), C(2, 100, 0, 5)], 1)).toBe(2))
  it('恰好 120 像素算命中，120.01 不算', () => {
    expect(pickDropTarget(at, [C(1, 120, 0, 5)], 99)).toBe(1)
    expect(pickDropTarget(at, [C(1, 120.01, 0, 5)], 99)).toBeNull()
  })
  it('两个星团离指针一样近时取 depth 小的', () =>
    expect(pickDropTarget(at, [C(1, 60, 0, 5, 90), C(2, -60, 0, 5, 70)], 99)).toBe(2))
  it('离指针最近的优先于更远的（不是按 depth 取）', () =>
    expect(pickDropTarget(at, [C(1, 100, 0, 5, 10), C(2, 40, 0, 5, 90)], 99)).toBe(2))
  it('没有候选、或列表为空：null', () => {
    expect(pickDropTarget(at, [C(1, 121, 0, 5)], 99)).toBeNull()
    expect(pickDropTarget(at, [], 99)).toBeNull()
  })
  it('maxDistancePx 可以显式给', () => expect(pickDropTarget(at, [C(1, 130, 0, 5)], 99, 150)).toBe(1))
})
