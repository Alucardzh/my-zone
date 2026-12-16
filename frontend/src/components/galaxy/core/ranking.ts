// 排名迁移的迁移条目类型（阶段 3）：场景的 planetMigrations / clusterMigrations 的输入形状。
// 2026-12-16 起不再做被动的升番/降番自动迁移——重排改由「点击星团」触发（见 GalaxyView
// 的 rearrangeClusterPlanets），星团迁移方法也暂不再被调用；两个类型保留给场景接口使用。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

/** 一颗星球的迁移：从哪个环 / 槽位挪到哪个环 / 槽位（环与槽位由 assignOrbits 按新排名算出） */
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
