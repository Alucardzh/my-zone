import { describe, it, expect } from 'vitest'
import {
  rankPlanets,
  ringCapacity,
  packRings,
  orbitSpeedFor,
  assignOrbits,
  slotAngle,
  carryOrbitPhase,
  ringRadius,
  clusterRadius,
  coreRadius,
  type OrbitHistory,
  type OrbitSlot,
  type PlanetRankInput,
} from '../clusterOrbits'
import { LAYOUT, ORBIT } from '../../settings'

const DAY = 86_400_000

describe('rankPlanets', () => {
  it('按折算后的热度降序，并列时按 id 升序（不看 sort_order）', () => {
    const now = 100 * DAY
    const a: PlanetRankInput = { id: 1, heat: 10, heatAt: now, sortOrder: 1 }
    const b: PlanetRankInput = { id: 2, heat: 40, heatAt: 0, sortOrder: 99 } // 折算后约 4.0（40 × 0.5^(100/30)）
    const c: PlanetRankInput = { id: 3, heat: 10, heatAt: now, sortOrder: 5 }
    expect(rankPlanets([a, b, c], now).map(p => p.id)).toEqual([1, 3, 2])
    // 热度并列：sort_order 大的不再排前，只按 id
    const d: PlanetRankInput = { id: 4, heat: 10, heatAt: now, sortOrder: 999 }
    expect(rankPlanets([c, d, a], now).map(p => p.id)).toEqual([1, 3, 4])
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

describe('slotAngle', () => {
  const FULL_TURN = Math.PI * 2
  it('环内按该环的实际颗数均匀铺开，相邻两环的起始角错开 ORBIT.ringPhaseOffset', () => {
    expect(slotAngle(0, 1, 0)).toBe(0)
    expect(slotAngle(1, 3, 0)).toBeCloseTo(FULL_TURN / 3, 12)
    expect(slotAngle(0, 6, 1)).toBeCloseTo(ORBIT.ringPhaseOffset, 12)
    expect(slotAngle(2, 6, 3)).toBeCloseTo((2 / 6) * FULL_TURN + 3 * ORBIT.ringPhaseOffset, 12)
  })
  it('assignOrbits 给出的轨道角就是 slotAngle', () => {
    for (const slot of assignOrbits([1, 2, 3, 4, 5, 6, 7, 8, 9])) {
      expect(slot.angle).toBe(slotAngle(slot.slot, slot.slots, slot.ring))
    }
  })
})

describe('carryOrbitPhase（跨重建保留公转相位）', () => {
  const FULL_TURN = Math.PI * 2
  /** 角度折算到 [0, 2π) */
  const wrap = (angle: number): number => ((angle % FULL_TURN) + FULL_TURN) % FULL_TURN
  /** 两个角是不是同一个方向（差 2π 的整数倍算相同）：把差值折算之后，离 0 的距离 */
  const apart = (a: number, b: number): number => {
    const d = wrap(a - b)
    return Math.min(d, FULL_TURN - d)
  }
  /** 重建之前的记录：每颗星球相对自己的槽位转过了 deltas[id]（同一环里角速度相同，差别来自被悬停锁定过） */
  const flown = (slots: OrbitSlot[], deltas: Record<number, number>): OrbitHistory[] =>
    slots.map(slot => ({ id: slot.id, ring: slot.ring, slotAngle: slot.angle, orbitAngle: slot.angle + deltas[slot.id] }))
  /** 场景里的做法：一个星团的槽位只由它自己的星球决定，重建时拿这个星团自己的旧记录去续相位 */
  const rebuild = (old: OrbitHistory[], ids: number[]): number[] => carryOrbitPhase(old, assignOrbits(ids))
  /** 重建之后每颗星球相对自己新槽位转过了多少（id → 相位）：留下来的是不是带着自己的相位，看它就知道 */
  const phases = (old: OrbitHistory[], ids: number[]): Map<number, number> => {
    const slots = assignOrbits(ids)
    const angles = carryOrbitPhase(old, slots)
    return new Map(slots.map((slot, i) => [slot.id, wrap(angles[i] - slot.angle)] as const))
  }

  it('只改名（槽位都没变）：每颗星球的新旧公转角是同一个角度，只差 2π 的整数倍', () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8]
    // 转过好几圈之后再重建：公转角是每帧累加的量，带得走的只有相对槽位转过了多少
    const old = assignOrbits(ids).map(
      slot => ({ id: slot.id, ring: slot.ring, slotAngle: slot.angle, orbitAngle: slot.angle + 30 * orbitSpeedFor(slot.ring) })
    )
    const angles = rebuild(old, ids)
    expect(angles).toHaveLength(old.length)
    old.forEach((record, i) => {
      expect(apart(angles[i], record.orbitAngle)).toBeLessThan(1e-9)
      // 星球在轨道上的位置不变
      expect(Math.cos(angles[i])).toBeCloseTo(Math.cos(record.orbitAngle), 12)
      expect(Math.sin(angles[i])).toBeCloseTo(Math.sin(record.orbitAngle), 12)
    })
    // 奇数环反转，旧公转角是负的也一样
    expect(old[6].orbitAngle).toBeLessThan(0)
  })

  it('别的星团增删：本星团每颗星球的角度不变', () => {
    const dev = [1, 2, 3, 4, 5, 6, 7]
    const deltas: Record<number, number> = { 1: 0.11, 2: 0.12, 3: 0.13, 4: 0.14, 5: 0.15, 6: 0.16, 7: 0.17 }
    const oldDev = flown(assignOrbits(dev), deltas)

    // DEV 只改了个名字：逐颗不变
    const devAngles = rebuild(oldDev, dev)
    oldDev.forEach((record, i) => expect(apart(devAngles[i], record.orbitAngle)).toBeLessThan(1e-9))
  })

  it('本星团增删：留下来的各带着自己的相位（槽位角变了也不变），新来的落在参考 delta 上', () => {
    const deltas: Record<number, number> = { 20: 0.5, 21: 0.6, 22: 99 }
    // 两颗变三颗：环里从两等分变成三等分，21 的槽位角从 π 变成 2π/3——它还在这个环里，相位不变。
    // 新来的 22 没有旧记录，落在参考 delta 上：留下来的是 20 与 21，取 id 小的 20
    const grown = phases(flown(assignOrbits([20, 21]), deltas), [20, 21, 22])
    expect(grown.get(20)).toBeCloseTo(0.5, 12)
    expect(grown.get(21)).toBeCloseTo(0.6, 12)
    expect(grown.get(22)).toBeCloseTo(0.5, 12)
    // 删掉一颗：槽位角变回去，留下来的照旧；不在 next 里的 22 不考虑，输出与 next 一一对应
    const shrunk = phases(flown(assignOrbits([20, 21, 22]), deltas), [20, 21])
    expect(shrunk.size).toBe(2)
    expect(shrunk.get(20)).toBeCloseTo(0.5, 12)
    expect(shrunk.get(21)).toBeCloseTo(0.6, 12)
  })

  it('环里插入一颗：留下来的各带着自己的相位（槽位往后挪了也不变），新来的落在参考 delta 上', () => {
    const deltas: Record<number, number> = { 1: 0.5, 2: 0.6, 3: 0.7, 9: 99 }
    // 三颗变四颗：环里从三等分变成四等分，2 与 3 的槽位都挪了；新来的 9 排在最后
    const result = phases(flown(assignOrbits([1, 2, 3]), deltas), [1, 2, 3, 9])
    expect(result.get(1)).toBeCloseTo(0.5, 12)
    expect(result.get(2)).toBeCloseTo(0.6, 12)
    expect(result.get(3)).toBeCloseTo(0.7, 12)
    // 参考取留下来的里 id 最小的 1
    expect(result.get(9)).toBeCloseTo(0.5, 12)
  })

  it('往满环最前面插一颗更热的：整环槽位都变，留下来的每一颗相位不变，新来的落在参考 delta 上', () => {
    const ids = [9, 1, 2, 3, 4, 5, 6]
    const before = assignOrbits([1, 2, 3, 4, 5, 6])
    const after = assignOrbits(ids)
    // 留在内环的 1–5 槽位都往后挪了一格
    for (const id of [1, 2, 3, 4, 5]) {
      expect(after.find(slot => slot.id === id)!.angle).not.toBe(before.find(slot => slot.id === id)!.angle)
    }
    const deltas: Record<number, number> = { 1: 0.5, 2: 0.6, 3: 0.7, 4: 0.8, 5: 0.9, 6: 1.0, 9: 99 }
    const result = phases(flown(before, deltas), ids)
    for (const id of [1, 2, 3, 4, 5]) expect(result.get(id)).toBeCloseTo(deltas[id], 12)
    // 参考取留下来的里 id 最小的 1（在 next 里排在它前面的 9 没有旧记录，当不了参考）
    expect(result.get(9)).toBeCloseTo(0.5, 12)

    // 整环带着同一个相位一起转时（最常见的情况）：留下来的之间仍是一个槽位的间隔，整环没有跳
    const together = phases(flown(before, { 1: 0.4, 2: 0.4, 3: 0.4, 4: 0.4, 5: 0.4, 6: 0.4 }), ids)
    for (const slot of after) expect(together.get(slot.id)).toBeCloseTo(0.4, 12)
    expect(after.filter(slot => slot.ring === 0).map(slot => slot.id)).toEqual([9, 1, 2, 3, 4, 5])
  })

  it('被挤到新一环的那一颗相位不变；挤过去的不止一颗时，跟着它们里 id 最小的一颗', () => {
    const deltas: Record<number, number> = { 1: 0.5, 2: 0.6, 3: 0.7, 4: 0.8, 5: 0.9, 6: 1.0, 9: 99, 10: 99 }
    const old = flown(assignOrbits([1, 2, 3, 4, 5, 6]), deltas)
    // 内环满了，6 被挤到新建的第二环、独自一颗：这个环里没有留下来的，它自己的 delta 就是参考值
    const one = phases(old, [9, 1, 2, 3, 4, 5, 6])
    expect(one.get(6)).toBeCloseTo(1.0, 12)
    // 一次挤过去两颗（5 与 6）：参考值取它们里 id 小的 5 的，两颗相位相同，仍按槽位隔开半个圈
    const ids = [9, 10, 1, 2, 3, 4, 5, 6]
    const slots = assignOrbits(ids)
    expect(slots.filter(slot => slot.ring === 1).map(slot => slot.id)).toEqual([5, 6])
    const angles = carryOrbitPhase(old, slots)
    const angleOf = (id: number): number => angles[slots.findIndex(slot => slot.id === id)]
    const two = phases(old, ids)
    expect(two.get(5)).toBeCloseTo(0.9, 12)
    expect(two.get(6)).toBeCloseTo(0.9, 12)
    expect(angleOf(6) - angleOf(5)).toBeCloseTo(Math.PI, 12)
  })

  it('换环：落在新环的参考 delta 上，不带走自己在旧环的 delta', () => {
    const deltas: Record<number, number> = { 1: 0.1, 2: 0.2, 3: 0.3, 4: 0.4, 5: 0.5, 6: 0.6, 7: 0.7, 8: 0.8 }
    const old = flown(assignOrbits([1, 2, 3, 4, 5, 6, 7, 8]), deltas)
    // 名次变了，6 与 7 对调：6 从内环换到第二环，7 从第二环换到内环
    const result = phases(old, [1, 2, 3, 4, 5, 7, 6, 8])
    // 留在原环的：各自的 delta
    for (const id of [1, 2, 3, 4, 5]) expect(result.get(id)).toBeCloseTo(deltas[id], 12)
    expect(result.get(8)).toBeCloseTo(0.8, 12)
    // 换进内环的 7：内环里留下来的是 1–5，参考值取 id 最小的 1 的
    expect(result.get(7)).toBeCloseTo(0.1, 12)
    // 换到第二环的 6：第二环里留下来的只有 8，参考值取它的
    expect(result.get(6)).toBeCloseTo(0.8, 12)
  })

  it('换了环、新槽位角又恰好等于旧槽位角：按新来者算（是不是留下来只看环，不看槽位角）', () => {
    // 2 原先独自在第二环（槽位角 0.8 = 第二环的起始角），现在换到内环、新槽位角恰好也是 0.8
    const sameAngle = 0.8
    const next: OrbitSlot[] = [
      { id: 1, ring: 0, slot: 0, slots: 2, angle: 0 },
      { id: 2, ring: 0, slot: 1, slots: 2, angle: sameAngle }
    ]
    const old: OrbitHistory[] = [
      { id: 1, ring: 0, slotAngle: 0, orbitAngle: 0.3 },
      { id: 2, ring: 1, slotAngle: sameAngle, orbitAngle: sameAngle + 0.9 }
    ]
    const [, angle] = carryOrbitPhase(old, next)
    // 不带走自己的 0.9，落在内环留下来那一颗（1）的相位上
    expect(wrap(angle - sameAngle)).toBeCloseTo(0.3, 12)
  })


  it('没有历史：等于槽位的基础角', () => {
    const next = assignOrbits([4, 3, 2, 1])
    expect(carryOrbitPhase([], next)).toEqual(next.map(slot => slot.angle))
    expect(carryOrbitPhase([], [])).toEqual([])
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
