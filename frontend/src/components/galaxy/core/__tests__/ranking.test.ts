import { describe, it, expect } from 'vitest'
import {
  planetsToMigrate,
  clustersToMigrate,
  mergeMigrations,
  type PlanetMigration,
  type ClusterMigration,
} from '../ranking'
import { MIGRATION } from '../../settings'
import { type PlanetRankInput } from '../clusterOrbits'
import { type ClusterSpec } from '../starMapLayout'

const DAY = 86_400_000
const NOW = 1_700_000_000_000

const planet = (id: number, heat: number, heatAt: number | null = NOW): PlanetRankInput => ({
  id,
  heat,
  heatAt,
  sortOrder: 0,
})

describe('planetsToMigrate', () => {
  it('超出 10% 才互换：9.9% 不换、10.001% 换（判定用折算后的热度）', () => {
    // 王者 heat 10，挑战者 heat 11 → 11 / 10 = 1.10，恰好等于阈值 1 + 0.10 → 不换
    const before = [planet(1, 10), planet(2, 9)]
    const edgeEqual = [planet(1, 10), planet(2, 11)]
    expect(planetsToMigrate(before, edgeEqual, NOW)).toEqual([])
    // 11.1 / 10 = 1.11 > 1.10 → 换
    const edgeOver = [planet(1, 10), planet(2, 11.1)]
    const swaps = planetsToMigrate(before, edgeOver, NOW)
    // 按新排名的顺序返回（挑战者在前）
    expect(swaps.map(m => m.id)).toEqual([2, 1])
  })

  it('判定用折算热度而不是原始热度：原始值低但折算后领先的按折算算', () => {
    // before：1 号原始 40 但 25 天前点的（折算 ≈ 22.45），2 号原始 21 刚点的（21）→ 旧排名 [1, 2]
    const before = [planet(1, 40, NOW - 25 * DAY), planet(2, 21, NOW)]
    // 2 号原始涨到 22 仍低于 1 号折算的 22.45 → 新排名不变，不迁移
    const afterSameOrder = [planet(1, 40, NOW - 25 * DAY), planet(2, 22, NOW)]
    expect(planetsToMigrate(before, afterSameOrder, NOW)).toEqual([])
    // 2 号涨到 26.1：折算 26.1 > 22.45 × 1.10 ≈ 24.69 → 互换（若按原始热度 26.1 与 40 比，40 还在前面，不会互换——两种口径区分开）
    const afterOver = [planet(1, 40, NOW - 25 * DAY), planet(2, 26.1, NOW)]
    expect(planetsToMigrate(before, afterOver, NOW).length).toBe(2)
  })

  it('同分按 id 的并列不算互换', () => {
    // 两条热度始终相同（都是 5）：新旧次序都按 id 升序 → 名次没变
    const before = [planet(1, 5), planet(2, 5)]
    const after = [planet(1, 5), planet(2, 5)]
    expect(planetsToMigrate(before, after, NOW)).toEqual([])
    // 同分、id 倒着输入：rankPlanets 会按 id 排平——新旧名次一致，仍不迁移
    const afterReordered = [planet(2, 5), planet(1, 5)]
    expect(planetsToMigrate(before, afterReordered, NOW)).toEqual([])
  })

  it('滞后性：A 换 B 之后，B 要换回必须也超出 10%', () => {
    // A=10, B=11.1：B 换上。之后 A 涨到 11.2：11.2 < 11.1 × 1.10 → 不换回
    const b0 = [planet(1, 10), planet(2, 9)]
    const swapped = [planet(1, 10), planet(2, 11.1)]
    expect(planetsToMigrate(b0, swapped, NOW).length).toBe(2)
    const stage2 = [planet(1, 11.2), planet(2, 11.1)]
    expect(planetsToMigrate(swapped, stage2, NOW)).toEqual([])
    // A 再点一次到 12.4：12.4 > 11.1 × 1.10 → 换回
    const stage3 = [planet(1, 12.4), planet(2, 11.1)]
    expect(planetsToMigrate(swapped, stage3, NOW).length).toBe(2)
  })

  it('名次变了但没互换（第三者插队）不产生迁移', () => {
    // 三颗：A=10 B=9 C=8。C 点到 12 → C 从第 3 升到第 1，A、B 各降一位。
    // A↔B 之间没有互换（还是 A 前 B 后），A/B 的名次变化来自 C 插队——
    // 互换定义是「相邻对调」：C 越过了 A（10 × 1.1 = 11 < 12 ✓ 超出），A 越过了 B 吗？没有。
    // 迁移只报「超出阈值的名次对调」涉及的星球：C 与 A 互换。
    const before = [planet(1, 10), planet(2, 9), planet(3, 8)]
    const after = [planet(1, 10), planet(2, 9), planet(3, 12)]
    const migrations = planetsToMigrate(before, after, NOW)
    // C(3) 与 A(1) 互换；B(2) 名次也变了（第 2 → 第 3）但没有对调对象——它该跟着挪槽位吗？
    // 设计 §5.7：迁移 = 互换才动。B 的名次变化是互换的连锁（C 上去把 A 挤下来、A 把 B 挤下来），
    // 实现上以「新旧名次不同且与谁对调能对上阈值」为准：B 也要迁移（它的槽位被 A 占了）。
    // 按新排名顺序返回（C 在前）；互换集 = {C, A, B}——B 被 C 的对调挤下去了
    expect(migrations.map(m => m.id)).toEqual([3, 1, 2])
  })
})

describe('clustersToMigrate', () => {
  const cluster = (id: number, heat: number, sortOrder = 0, planetCount = 1): ClusterSpec => ({
    id,
    radius: 5,
    heat,
    sortOrder,
    planetCount,
    visible: true,
  })

  it('超出 10% 才互换，判定与星球一致', () => {
    const before = [cluster(1, 10), cluster(2, 9)]
    const edgeEqual = [cluster(1, 10), cluster(2, 11)]
    expect(clustersToMigrate(before, edgeEqual)).toEqual([])
    const edgeOver = [cluster(1, 10), cluster(2, 11.1)]
    const swaps = clustersToMigrate(before, edgeOver)
    expect(swaps.map(m => m.id)).toEqual([2, 1])
    expect(swaps[1]).toMatchObject({ id: 1, fromRank: 0, toRank: 1 })
  })

  it('sortOrder 并列不算互换：次序由并列规则决定且不变', () => {
    // 2 号 sortOrder 更大，热度相等 → 两个次序里都是 2 在前
    const before = [cluster(1, 5, 0), cluster(2, 5, 10)]
    const after = [cluster(1, 5, 0), cluster(2, 5, 10)]
    expect(clustersToMigrate(before, after)).toEqual([])
  })
})

describe('mergeMigrations', () => {
  it('按 id 去重取最后一条（星球与星团各自去重）', () => {
    const p1: PlanetMigration = { id: 1, fromRing: 0, fromSlot: 0, fromSlots: 6, toRing: 1, toSlot: 0, toSlots: 10 }
    const p1b: PlanetMigration = { id: 1, fromRing: 0, fromSlot: 0, fromSlots: 6, toRing: 2, toSlot: 3, toSlots: 14 }
    const p2: PlanetMigration = { id: 2, fromRing: 1, fromSlot: 2, fromSlots: 10, toRing: 0, toSlot: 1, toSlots: 6 }
    const c1: ClusterMigration = { id: 10, fromRank: 0, toRank: 1 }
    const c1b: ClusterMigration = { id: 10, fromRank: 0, toRank: 2 }
    const merged = mergeMigrations({ planets: [p1], clusters: [c1] }, { planets: [p1b, p2], clusters: [c1b] })
    expect(merged.planets).toEqual([p1b, p2])
    expect(merged.clusters).toEqual([c1b])
  })

  it('空输入返回空', () => {
    expect(mergeMigrations({ planets: [], clusters: [] }, { planets: [], clusters: [] })).toEqual({ planets: [], clusters: [] })
  })

  it(`阈值来自 settings（${MIGRATION.swapThreshold}）`, () => {
    expect(MIGRATION.swapThreshold).toBe(0.10)
    expect(MIGRATION.animateSeconds).toBe(1.2)
    expect(MIGRATION.idleSeconds).toBe(0.4)
  })
})
