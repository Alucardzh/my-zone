// 阶段 3 Task 4：热度变化 → 迁移的接线纯函数。
// 输入是「热度变化前后的全量星球输入 + 分类清单 + 星球归属」，输出是可直接交给场景的迁移清单
// （星球带新旧环 / 槽位，星团带目标位置）。排序与阈值判定都在 core/ranking 与 core/clusterOrbits。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { assignOrbits, rankPlanets, type PlanetRankInput } from './clusterOrbits'
import { clusterSpecsFrom, layoutStarMap, rankClusters, type ClusterSpec } from './starMapLayout'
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

  // ---- 星球：按所在星团分组回填环 / 槽位 ----
  const planetMigrations = planetsToMigrate(before, after, now)
  const planets: PlanetMigration[] = []
  for (const candidate of planetMigrations) {
    const clusterId = clusterOfPlanet.get(candidate.id)
    if (clusterId === undefined) continue
    const beforeMembers = membersOf(before, clusterId, clusterOfPlanet, now)
    const afterMembers = membersOf(after, clusterId, clusterOfPlanet, now)
    if (beforeMembers.length === 0 || afterMembers.length === 0) continue
    const oldSlot = assignOrbits(beforeMembers).find(slot => slot.id === candidate.id)
    const newSlot = assignOrbits(afterMembers).find(slot => slot.id === candidate.id)
    if (!oldSlot || !newSlot) continue
    // 环 / 槽位都没变（只是名次对调落在了同环同槽——理论上不会，互换必换槽位）时跳过
    if (oldSlot.ring === newSlot.ring && oldSlot.slot === newSlot.slot && oldSlot.slots === newSlot.slots) continue
    planets.push({
      id: candidate.id,
      fromRing: oldSlot.ring,
      fromSlot: oldSlot.slot,
      fromSlots: oldSlot.slots,
      toRing: newSlot.ring,
      toSlot: newSlot.slot,
      toSlots: newSlot.slots,
    })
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
  const oldRankById = new Map(rankClusters(beforeSpecs).map((spec, index) => [spec.id, index] as const))
  const newPlacements = layoutStarMap(afterSpecs)
  const placementById = new Map(newPlacements.map(p => [p.id, p] as const))
  const clusterMigrations = clustersToMigrate(beforeSpecs, afterSpecs)
    // 目标位置从落位拿；星团不在落位里（不可见且没落位——layoutStarMap 对隐藏的也占位）时跳过
    .map(migration => {
      const placement = placementById.get(migration.id)
      void oldRankById
      if (!placement) return null
      return {
        id: migration.id,
        fromRank: migration.fromRank,
        toRank: migration.toRank,
        toPosition: { x: placement.position.x, y: placement.position.y, z: placement.position.z },
      }
    })
    .filter((m): m is NonNullable<typeof m> => m !== null)

  return { planets, clusters: clusterMigrations }
}

/** 某个星团的成员 id：按归属过滤后按 rankPlanets（折算到 now）排好——assignOrbits 的输入口径 */
function membersOf(input: PlanetRankInput[], clusterId: number, clusterOfPlanet: ClusterOfPlanet, now: number): number[] {
  const members = input.filter(p => clusterOfPlanet.get(p.id) === clusterId)
  return rankPlanets(members, now).map(p => p.id)
}
