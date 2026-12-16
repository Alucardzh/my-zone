// 阶段 3 Task 4：热度变化 → 迁移的接线纯函数。
// 输入是「热度变化前后的全量星球输入 + 分类清单 + 星球归属」，输出是可直接交给场景的迁移清单
// （星球带新旧环 / 槽位，星团带目标位置）。排序与阈值判定都在 core/ranking 与 core/clusterOrbits。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { assignOrbits, rankPlanets, type PlanetRankInput } from './clusterOrbits'
import { clusterSpecsFrom, layoutStarMap, type ClusterSpec } from './starMapLayout'
import { clustersToMigrate, planetsToMigrate, type ClusterMigration, type PlanetMigration } from './ranking'

/** 分类清单的最小形状（GalaxyView 从 store 组装；星球的折算热度经 sites 传给 clusterSpecsFrom） */
export interface MigrationCategory {
  id: number
  sortOrder: number
  visible: boolean
}

/** 某星球的归属星团 id（迁移不改归属，before / after 共用一份） */
export type ClusterOfPlanet = ReadonlyMap<number, number>

/** 一次迁移计算的输入：热度变化前后的星球全量、分类清单、归属、时刻 */
export interface MigrationInput {
  before: PlanetRankInput[]
  after: PlanetRankInput[]
  categories: MigrationCategory[]
  clusterOfPlanet: ClusterOfPlanet
  now: number
}

/** 一次迁移计算的产出：可直接交给 scene.planetMigrations / scene.clusterMigrations */
export interface ResolvedMigration {
  planets: PlanetMigration[]
  clusters: Array<ClusterMigration & { toPosition: { x: number; y: number; z: number } }>
}

/**
 * 解析迁移：星球按「所在星团的成员排名」回填新旧环 / 槽位（星团的环序是星团内部独立的），
 * 星团按「新旧两次 clusterSpecsFrom + layoutStarMap」拿名次与目标位置。
 * 星球不在任何分类里（刚被删除）或星团查不到归属时跳过。
 */
export function resolveMigrations(input: MigrationInput): ResolvedMigration {
  const { before, after, categories, clusterOfPlanet, now } = input

  // ---- 星球：按星团逐个「按新排名重新分配槽位」 ----
  // 阈值闸门：星团内出现「超出阈值的名次对调」（planetsToMigrate 非空）才接受这次排名变更。
  // 一旦接受，按新排名给该星团**全体成员**重新分配槽位——升番与降番一起迁。
  // 只迁被判定为对调的少数星球会让它落进原地不动星球的槽位（图标重叠），
  // 被挤下去的星球也不动，槽位出现空洞（分布不均）——2026-12-16 用户实测。
  const planets: PlanetMigration[] = []
  for (const category of categories) {
    const beforeMembers = before.filter(p => clusterOfPlanet.get(p.id) === category.id)
    const afterMembers = after.filter(p => clusterOfPlanet.get(p.id) === category.id)
    if (beforeMembers.length === 0 || afterMembers.length === 0) continue
    if (planetsToMigrate(beforeMembers, afterMembers, now).length === 0) continue

    const oldSlots = assignOrbits(rankPlanets(beforeMembers, now).map(p => p.id))
    const newSlots = assignOrbits(rankPlanets(afterMembers, now).map(p => p.id))
    const oldSlotById = new Map(oldSlots.map(slot => [slot.id, slot] as const))
    for (const newSlot of newSlots) {
      const oldSlot = oldSlotById.get(newSlot.id)
      // 新成员（before 里没有）不在迁移口径内——增删成员会触发重建，不走迁移
      if (!oldSlot) continue
      if (oldSlot.ring === newSlot.ring && oldSlot.slot === newSlot.slot && oldSlot.slots === newSlot.slots) continue
      planets.push({
        id: newSlot.id,
        fromRing: oldSlot.ring,
        fromSlot: oldSlot.slot,
        fromSlots: oldSlot.slots,
        toRing: newSlot.ring,
        toSlot: newSlot.slot,
        toSlots: newSlot.slots,
      })
    }
  }

  // ---- 星团：新旧两次折算 + 排名 + 落位 ----
  // 星球输入给 clusterSpecsFrom 折算星团热度（before / after 各一次）
  const toSpec = (input: PlanetRankInput[]): ClusterSpec[] =>
    clusterSpecsFrom(
      categories.map(category => ({
        id: category.id,
        sortOrder: category.sortOrder,
        visible: category.visible,
        sites: input
          .filter(p => clusterOfPlanet.get(p.id) === category.id)
          .map(p => ({ heat: p.heat, heatAt: p.heatAt, sortOrder: 0 })),
      })),
      now,
    )
  const beforeSpecs = toSpec(before)
  const afterSpecs = toSpec(after)
  // 阈值闸门同上：出现超出阈值的名次对调才接受这次重排；接受后按新落位把
  // **所有名次变了的星团**一起迁（与星球同一口径——只迁对调对会让升番星团
  // 覆盖原位置的星团、被挤者不降，分布不均）
  const beforePlacements = layoutStarMap(beforeSpecs)
  const afterPlacements = layoutStarMap(afterSpecs)
  const oldPlacementById = new Map(beforePlacements.map(p => [p.id, p] as const))
  const accepted = clustersToMigrate(beforeSpecs, afterSpecs).length > 0
  const clusterMigrations = accepted
    ? afterPlacements.flatMap(placement => {
        const oldPlacement = oldPlacementById.get(placement.id)
        if (!oldPlacement || oldPlacement.rank === placement.rank) return []
        return [
          {
            id: placement.id,
            fromRank: oldPlacement.rank,
            toRank: placement.rank,
            toPosition: { x: placement.position.x, y: placement.position.y, z: placement.position.z },
          },
        ]
      })
    : []

  return { planets, clusters: clusterMigrations }
}
