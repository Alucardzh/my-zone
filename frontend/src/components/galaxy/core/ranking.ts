// 排名迁移的纯函数：热度变化后，算出「哪些星球 / 星团的名次真的互换了、该挪到哪」。
// 规则（设计 §5.7）：只有名次互换才迁移，且挑战者折算热度要超出对方 10% 以上才互换——
// 防止两个热度接近的目标因每次点击来回互换（滞后效应）。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { MIGRATION } from '../settings'
import { decayHeat } from './heat'
import { rankPlanets, type PlanetRankInput } from './clusterOrbits'
import { rankClusters, type ClusterSpec } from './starMapLayout'

/** 一颗星球的迁移：从哪个环 / 槽位挪到哪个环 / 槽位（环与槽位由调用方按名次用 assignOrbits 算出） */
export interface PlanetMigration {
  id: number
  fromRing: number
  fromSlot: number
  fromSlots: number
  toRing: number
  toSlot: number
  toSlots: number
}

/** 一个星团的迁移：从哪个名次挪到哪个名次（0 = 离主星最近） */
export interface ClusterMigration {
  id: number
  fromRank: number
  toRank: number
}

/** 一次合并后的迁移清单：星球与星团各按 id 去重、取最后一次 */
export interface MigrationBatch {
  planets: PlanetMigration[]
  clusters: ClusterMigration[]
}

/**
 * 挑战者是否「超出阈值」：challenger > incumbent × (1 + swapThreshold)（严格大于，相等不换）。
 * 两边都应是折算到同一时刻的热度；0 热度对 0 热度不构成超出。
 */
function exceedsBy(challenger: number, incumbent: number): boolean {
  return challenger > incumbent * (1 + MIGRATION.swapThreshold)
}

/**
 * 热度变化前后各排一次名，找出「名次互换」的星球对。
 * 互换的定义：两个星球在新旧两次排名里互占了对方的名次（相邻对调，含隔着其它星球的对调——
 * 只要 i 在旧的排名里压着 j、新的排名里反过来，且超出了阈值）。
 * 并列重排（同分按 id）不算互换：新旧名次一致时不产生迁移；
 * 第三者插队导致的连带位移不算它自己的互换，但它的槽位被换位者占了，也要一起挪
 * ——所以返回的是「所有名次变了且能归入某次对调的星球」，对调双方都要报。
 */
export function planetsToMigrate(
  before: PlanetRankInput[],
  after: PlanetRankInput[],
  now: number,
): PlanetMigration[] {
  const oldOrder = rankPlanets(before, now)
  const newOrder = rankPlanets(after, now)
  // 旧名次表：id → 名次
  const oldRankById = new Map(oldOrder.map((p, index) => [p.id, index] as const))

  // 找出全部「超出阈值的对调」：新的排名里每一对逆序（旧的前、新的后）且挑战者超出被换者
  const newRankById = new Map(newOrder.map((p, index) => [p.id, index] as const))
  const heatById = new Map(after.map(p => [p.id, p.heat] as const))
  const heatAtById = new Map(after.map(p => [p.id, p.heatAt] as const))
  const swapped = new Set<number>()
  for (let i = 0; i < newOrder.length; i++) {
    for (let j = i + 1; j < newOrder.length; j++) {
      const ahead = newOrder[i]
      const behind = newOrder[j]
      const oldAhead = oldRankById.get(ahead.id) ?? -1
      const oldBehind = oldRankById.get(behind.id) ?? -1
      // 新排名里 ahead 在前；旧排名里它如果在后面，就是一对对调
      if (oldAhead <= oldBehind) continue
      // ahead 是挑战者：它的折算热度要超出 behind 才算有效互换
      const challengerHeat = decayHeat(heatById.get(ahead.id) ?? 0, heatAtById.get(ahead.id) ?? null, now)
      const incumbentHeat = decayHeat(heatById.get(behind.id) ?? 0, heatAtById.get(behind.id) ?? null, now)
      if (exceedsBy(challengerHeat, incumbentHeat)) {
        swapped.add(ahead.id)
        swapped.add(behind.id)
      }
    }
  }

  // 名次没变的星球不迁移；名次变了的星球里，只有卷入对调的才迁移
  //（没卷入对调但名次变了 = 并列重排或无关变化，环序由重建负责）
  const result: PlanetMigration[] = []
  for (const p of newOrder) {
    if (!swapped.has(p.id)) continue
    if (oldRankById.get(p.id) === newRankById.get(p.id)) continue
    result.push({ id: p.id, fromRing: 0, fromSlot: 0, fromSlots: 1, toRing: 0, toSlot: 0, toSlots: 1 })
  }
  // 环 / 槽位由调用方（StarScene）按新旧两次 assignOrbits 填——纯函数这边给不出环容量上下文。
  // 用占位的 0/0/1 返回，接口字段保留（调用方填完再交给场景）。
  return result
}

/**
 * 星团版：输入是新旧两次的 ClusterSpec 全量（或至少含 id / heat / sortOrder / planetCount / radius / visible），
 * 排序规则与 rankClusters 一致，10% 规则与星球一致。名次按排序后的下标（0 = 离主星最近）。
 */
export function clustersToMigrate(before: ClusterSpec[], after: ClusterSpec[]): ClusterMigration[] {
  const oldOrder = rankClusters(before)
  const newOrder = rankClusters(after)
  const oldRankById = new Map(oldOrder.map((c, index) => [c.id, index] as const))
  const heatById = new Map(after.map(c => [c.id, c.heat] as const))

  const swapped = new Set<number>()
  for (let i = 0; i < newOrder.length; i++) {
    for (let j = i + 1; j < newOrder.length; j++) {
      const ahead = newOrder[i]
      const behind = newOrder[j]
      const oldAhead = oldRankById.get(ahead.id) ?? -1
      const oldBehind = oldRankById.get(behind.id) ?? -1
      if (oldAhead <= oldBehind) continue
      // 星团的热度已经是折算口径（clusterSpecsFrom 折算过），直接比
      if (exceedsBy(heatById.get(ahead.id) ?? 0, heatById.get(behind.id) ?? 0)) {
        swapped.add(ahead.id)
        swapped.add(behind.id)
      }
    }
  }

  const result: ClusterMigration[] = []
  for (let index = 0; index < newOrder.length; index++) {
    const c = newOrder[index]
    if (!swapped.has(c.id)) continue
    const from = oldRankById.get(c.id)
    if (from === undefined || from === index) continue
    result.push({ id: c.id, fromRank: from, toRank: index })
  }
  return result
}

/**
 * 合并两次迁移清单：按 id 去重、取最后一次（同一次排队窗口里热度可能连变多次，
 * 只有最终名次有意义）。星球与星团各自去重。
 */
export function mergeMigrations(pending: MigrationBatch, next: MigrationBatch): MigrationBatch {
  const planets = new Map(pending.planets.map(m => [m.id, m] as const))
  for (const m of next.planets) planets.set(m.id, m)
  const clusters = new Map(pending.clusters.map(m => [m.id, m] as const))
  for (const m of next.clusters) clusters.set(m.id, m)
  return { planets: [...planets.values()], clusters: [...clusters.values()] }
}
