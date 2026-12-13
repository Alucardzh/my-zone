import { describe, it, expect } from 'vitest'
import { flatPositions } from '../flatLayout'
import type { ClusterPlacement } from '../starMapLayout'
import { vec3 } from '../vec'
import { FORM } from '../../settings'

/** 造一个落位：id 与位置，rank/idealRadius 用不上但接口要求有 */
const placement = (id: number, x: number, y: number, z: number, radius = 5): ClusterPlacement => ({
  id,
  position: vec3(x, y, z),
  direction: vec3(0, 1, 0),
  rank: 0,
  idealRadius: 0,
  radius,
})

describe('flatPositions', () => {
  it('高度归零、方位角与水平距离与立体一致（空间记忆）', () => {
    const p = placement(1, 30, 40, 0) // 水平距离 √(30²+0²)=30，方位角 atan2(30, 0)
    const flat = flatPositions([p])
    const v = flat.get(1)!
    expect(v.y).toBe(0)
    expect(v.x).toBeCloseTo(30, 9)
    expect(v.z).toBeCloseTo(0, 9)
    // 带高度的：水平投影不变
    const p2 = placement(2, 3, 4, 12) // 水平距离 = √(3²+12²)=12.37
    const flat2 = flatPositions([p2])
    const v2 = flat2.get(2)!
    expect(v2.y).toBe(0)
    expect(Math.hypot(v2.x, v2.z)).toBeCloseTo(Math.hypot(3, 12), 6)
    // 方向不变：x/z 比例一致
    expect(v2.x / 3).toBeCloseTo(v2.z / 12, 6)
  })

  it('上下叠着的两个星团摊平后被推开（平面内不重叠）', () => {
    // 立体时 x/z 几乎相同、y 相差大——摊平后平面距离远小于半径和
    const a = placement(1, 10, 40, 0, 5)
    const b = placement(2, 11, -30, 1, 5)
    const flat = flatPositions([a, b])
    const va = flat.get(1)!
    const vb = flat.get(2)!
    const dist = Math.hypot(va.x - vb.x, va.z - vb.z)
    // 至少分开到两个半径加 mapGap
    expect(dist).toBeGreaterThanOrEqual(5 + 5)
  })

  it('水平方向本来就分开的星团摊平后位置不动', () => {
    const a = placement(1, 40, 30, 0, 5)
    const b = placement(2, -40, -30, 0, 5)
    const flat = flatPositions([a, b])
    expect(flat.get(1)!.x).toBeCloseTo(40, 6)
    expect(flat.get(1)!.z).toBeCloseTo(0, 6)
    expect(flat.get(2)!.x).toBeCloseTo(-40, 6)
    expect(flat.get(2)!.z).toBeCloseTo(-0, 6)
  })

  it('推开的位移有界（空间记忆不被大位移破坏）', () => {
    const a = placement(1, 10, 40, 0, 5)
    const b = placement(2, 11, -30, 1, 5)
    const flat = flatPositions([a, b])
    const va = flat.get(1)!
    // 推开后离原平面投影不远：位移上限取星团直径的量级
    const shift = Math.hypot(va.x - 10, va.z - 0)
    expect(shift).toBeLessThan(25)
  })

  it('空输入返回空 Map；确定性：同输入两次一致', () => {
    expect(flatPositions([]).size).toBe(0)
    const a = placement(1, 10, 40, 0, 5)
    const b = placement(2, 11, -30, 1, 5)
    const r1 = flatPositions([a, b])
    const r2 = flatPositions([a, b])
    for (const [id, v] of r1) {
      expect(r2.get(id)).toEqual(v)
    }
  })

  it(`FORM 组的阈值符合设计（${FORM.flatBelowZoom} / ${FORM.solidAboveZoom}）`, () => {
    expect(FORM.flatBelowZoom).toBe(0.5)
    expect(FORM.solidAboveZoom).toBe(0.75)
    expect(FORM.morphSeconds).toBe(1.2)
    expect(FORM.idleSeconds).toBe(60)
    expect(FORM.cruiseSpeedDegPerSec).toBe(1)
    expect(FORM.focusElevationDeg).toBe(60)
    expect(FORM.recoverSeconds).toBe(1.0)
  })
})
