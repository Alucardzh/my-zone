import { describe, it, expect } from 'vitest'
import { resolveMigrations, type MigrationCategory } from '../migrationPipeline'
import type { PlanetRankInput } from '../clusterOrbits'

const NOW = 1_700_000_000_000

const planet = (id: number, heat: number, heatAt: number | null = NOW): PlanetRankInput => ({
  id,
  heat,
  heatAt,
  sortOrder: 0,
})

const category = (id: number): MigrationCategory => ({ id, sortOrder: 0, visible: true })

describe('resolveMigrations', () => {
  it('星团内两颗星球互换 → 迁移带新旧环 / 槽位，星团热度没变不迁', () => {
    // 一个分类（id 1）两颗星球：1 号 heat 10，2 号 heat 9。2 号涨到 12（> 10 × 1.1）→ 互换
    const before = [planet(1, 10), planet(2, 9)]
    const after = [planet(1, 10), planet(2, 12)]
    const clusterOfPlanet = new Map([
      [1, 1],
      [2, 1],
    ])
    const result = resolveMigrations({ before, after, categories: [category(1)], clusterOfPlanet, now: NOW })
    console.log('DEBUG planets:', JSON.stringify(result.planets))
    // 1 号：旧 [ring0 slot0] → 新 [ring0 slot1]（slots=2 的环两颗互调）
    const m1 = result.planets.find(m => m.id === 1)
    const m2 = result.planets.find(m => m.id === 2)
    expect(m1).toMatchObject({ id: 1, fromRing: 0, fromSlot: 0, toRing: 0, toSlot: 1, toSlots: 2 })
    expect(m2).toMatchObject({ id: 2, fromRing: 0, fromSlot: 1, toRing: 0, toSlot: 0, toSlots: 2 })
    // 星团热度 = 成员之和（10+9=19 → 10+12=22），只有一个星团没有对调对象
    expect(result.clusters).toEqual([])
  })

  it('不足 10% 的变化不迁移', () => {
    const before = [planet(1, 10), planet(2, 9)]
    const after = [planet(1, 10), planet(2, 11)] // 11 = 10 × 1.10，严格大于才换
    const clusterOfPlanet = new Map([
      [1, 1],
      [2, 1],
    ])
    const result = resolveMigrations({ before, after, categories: [category(1)], clusterOfPlanet, now: NOW })
    expect(result.planets).toEqual([])
  })

  it('两个星团：一颗星球的热度变化足够大 → 星团热度互换 → 星团迁移带目标位置', () => {
    // 分类 1 两颗星球（heat 10 与 9）、分类 2 两颗（heat 5 与 4）。
    // 分类 2 的星球 3 涨到 30 → 分类 2 热度 34 > 分类 1 的 19 × 1.1 = 20.9 → 星团互换
    const before = [planet(1, 10), planet(2, 9), planet(3, 5), planet(4, 4)]
    const after = [planet(1, 10), planet(2, 9), planet(3, 30), planet(4, 4)]
    const clusterOfPlanet = new Map([
      [1, 1],
      [2, 1],
      [3, 2],
      [4, 2],
    ])
    const result = resolveMigrations({
      before,
      after,
      categories: [category(1), category(2)],
      clusterOfPlanet,
      now: NOW,
    })
    // 星球 3 在星团 2 内本来就是最热的（before 里 5 > 4），涨到 30 名次不变 → 星球不迁移
    //（互换才迁移；星团迁移来自星团热度和的变化）
    expect(result.planets.length).toBe(0)
    // 星团 2 与星团 1 互换
    expect(result.clusters.length).toBe(2)
    const m2 = result.clusters.find(m => m.id === 2)
    const m1 = result.clusters.find(m => m.id === 1)
    expect(m2).toMatchObject({ id: 2, fromRank: 1, toRank: 0 })
    expect(m1).toMatchObject({ id: 1, fromRank: 0, toRank: 1 })
    // 目标位置非零（layoutStarMap 的落位）
    expect(m2!.toPosition).not.toEqual({ x: 0, y: 0, z: 0 })
  })

  it('星球不在任何分类（归属缺失）时跳过', () => {
    const before = [planet(1, 10), planet(2, 9)]
    const after = [planet(1, 10), planet(2, 12)]
    const clusterOfPlanet = new Map([[1, 1]]) // 2 号没有归属
    const result = resolveMigrations({ before, after, categories: [category(1)], clusterOfPlanet, now: NOW })
    expect(result.planets).toEqual([])
  })
})
