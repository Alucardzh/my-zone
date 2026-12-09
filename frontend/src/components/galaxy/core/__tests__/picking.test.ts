import { describe, it, expect } from 'vitest'
import { pickAt, resolveClick, type PlanetScreen, type ClusterScreen, type PressedTarget } from '../picking'

const P = (id: number, x: number, y: number, radius = 6, depth = 50): PlanetScreen => ({ id, x, y, radius, depth })
const C = (id: number, x: number, y: number, radius: number, depth = 100): ClusterScreen => ({ id, x, y, radius, depth })

describe('pickAt', () => {
  it('很小的星球也有 16 像素的可点半径', () => {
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
  it('星球优先于它所在的星团', () =>
    expect(pickAt(5, 0, [P(7, 0, 0)], [C(3, 0, 0, 80)])).toEqual({ kind: 'planet', id: 7 }))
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
