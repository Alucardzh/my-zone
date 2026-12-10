import { describe, it, expect } from 'vitest'
import {
  rankPlanets,
  ringCapacity,
  packRings,
  orbitSpeedFor,
  assignOrbits,
  ringRadius,
  clusterRadius,
  coreRadius,
  type PlanetRankInput,
} from '../clusterOrbits'
import { LAYOUT } from '../../settings'

const DAY = 86_400_000

describe('rankPlanets', () => {
  it('按折算后的热度降序，并列时按 sort_order 降序、id 升序', () => {
    const now = 100 * DAY
    const a: PlanetRankInput = { id: 1, heat: 10, heatAt: now, sortOrder: 1 }
    const b: PlanetRankInput = { id: 2, heat: 40, heatAt: 0, sortOrder: 99 } // 折算后约 4.0（40 × 0.5^(100/30)）
    const c: PlanetRankInput = { id: 3, heat: 10, heatAt: now, sortOrder: 5 }
    expect(rankPlanets([a, b, c], now).map(p => p.id)).toEqual([3, 1, 2])
  })
  it('返回新数组，不修改入参顺序', () => {
    const now = 0
    const a: PlanetRankInput = { id: 1, heat: 1, heatAt: null, sortOrder: 1 }
    const b: PlanetRankInput = { id: 2, heat: 2, heatAt: null, sortOrder: 1 }
    const input = [a, b]
    rankPlanets(input, now)
    expect(input.map(p => p.id)).toEqual([1, 2])
  })
})

describe('ringCapacity / packRings', () => {
  it('环容量 = 6 + ring × 4', () => {
    expect(ringCapacity(0)).toBe(6)
    expect(ringCapacity(2)).toBe(14)
  })
  it('packRings：0 颗为空、7 颗溢出一颗到第二环、17 颗跨三环', () => {
    expect(packRings(0)).toEqual([])
    expect(packRings(7)).toEqual([6, 1])
    expect(packRings(17)).toEqual([6, 10, 1])
  })
})

describe('assignOrbits', () => {
  it('前 6 颗在内环，第 7 颗进第二环', () => {
    const o = assignOrbits([1, 2, 3, 4, 5, 6, 7])
    expect(o[0]).toMatchObject({ id: 1, ring: 0, slot: 0, slots: 6 })
    expect(o[6]).toMatchObject({ id: 7, ring: 1, slot: 0, slots: 1 }) // 第二环只有 1 颗：slots 是实际颗数
  })
  it('同一环内相位均匀分布', () => {
    const o = assignOrbits([1, 2, 3])
    expect(o[1].angle - o[0].angle).toBeCloseTo((2 * Math.PI) / 3)
  })
  it('排在前面的星球分到内环', () =>
    expect(assignOrbits([9, 8, 7, 6, 5, 4, 3, 2, 1]).find(s => s.id === 9)!.ring).toBe(0))
  it('空列表与单颗', () => {
    expect(assignOrbits([])).toEqual([])
    expect(assignOrbits([42])[0]).toMatchObject({ id: 42, ring: 0, slots: 1, angle: 0 })
  })
})

describe('半径公式', () => {
  it('星团半径：0 颗为 3，6 颗为 5.5，7 颗为 8.4', () => {
    expect(clusterRadius(0)).toBe(3)
    expect(clusterRadius(6)).toBeCloseTo(5.5)
    expect(clusterRadius(7)).toBeCloseTo(8.4)
  })
  it('环半径随展开程度缩放', () => {
    expect(ringRadius(1, 1)).toBeCloseTo(6.6)
    expect(ringRadius(1, LAYOUT.spreadFar)).toBeCloseTo(4.95)
  })
  it('核心半径随星球数增长并封顶', () => {
    expect(coreRadius(0)).toBeCloseTo(1.4)
    expect(coreRadius(2)).toBeCloseTo(1.6)
    expect(coreRadius(20)).toBeCloseTo(2.2)
  })
})

describe('orbitSpeedFor', () => {
  it('最内环 0.32 弧度/秒，逐环递减', () => {
    expect(orbitSpeedFor(0)).toBeCloseTo(0.32, 10)
    expect(orbitSpeedFor(2)).toBeCloseTo(0.32 / 1.8, 10)
  })
  it('奇数环反转', () => {
    expect(orbitSpeedFor(1)).toBeCloseTo(-(0.32 / 1.4), 10)
    expect(orbitSpeedFor(3)).toBeCloseTo(-(0.32 / 2.2), 10)
  })
})
