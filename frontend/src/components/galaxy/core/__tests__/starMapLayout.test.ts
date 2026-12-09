import { it, expect } from 'vitest'
import { rankClusters, layoutStarMap, type ClusterSpec, type ClusterPlacement } from '../starMapLayout'
import { clusterRadius } from '../clusterOrbits'
import { clusterDirection } from '../direction'
import { vecLength, vecDistance, vecNormalize, vecScale } from '../vec'
import { LAYOUT } from '../../settings'

const COUNTS = [20, 23, 2, 2, 2, 2, 16, 12, 20, 2, 2, 4, 14, 2, 2, 4, 12, 5, 2, 2]   // 与预览页一致
const spec = (id: number, radius: number, heat = 0): ClusterSpec => ({ id, radius, heat, sortOrder: 0, planetCount: 0, visible: true })
const mockSet = (): ClusterSpec[] => COUNTS.map((n, i) => spec(i + 1, clusterRadius(n)))
const byId = (out: ClusterPlacement[], id: number) => out.find(c => c.id === id)!

it('空输入返回空数组', () => expect(layoutStarMap([])).toEqual([]))
it('同样的输入必然得到同样的结果', () => expect(layoutStarMap(mockSet())).toEqual(layoutStarMap(mockSet())))
it('越热的星团离主星越近，第 0 名的理想半径就是 R_min', () => {
  const out = layoutStarMap([100, 80, 60, 40, 20, 0].map((heat, i) => spec(i + 1, 4, heat)))
  expect(vecLength(byId(out, 1).position)).toBeLessThan(vecLength(byId(out, 6).position))
  expect(byId(out, 1).rank).toBe(0)
  expect(byId(out, 1).idealRadius).toBeCloseTo(4 + LAYOUT.homeStarRadius + LAYOUT.mapMinMargin)
})
it('任意两个星团不重叠', () => {
  const set = mockSet(); const out = layoutStarMap(set)
  for (const a of set) for (const b of set) if (a.id < b.id) {
    expect(vecDistance(byId(out, a.id).position, byId(out, b.id).position))
      .toBeGreaterThanOrEqual(a.radius + b.radius + LAYOUT.mapGap - 1e-6)
  }
})
it('新增一个星团时，没被它挤到的星团原地不动', () => {
  const before = layoutStarMap(mockSet())
  const after = layoutStarMap([...mockSet(), spec(21, 8.4)])
  for (const b of before) expect(byId(after, b.id).position).toEqual(b.position)
})
it('隐藏星团照样占位：改可见性不改变任何位置', () => {
  const set = mockSet(); const all = layoutStarMap(set)
  expect(layoutStarMap(set.map((c, i) => (i % 3 === 0 ? { ...c, visible: false } : c)))).toEqual(all)
})
it('方向只由 id 决定，热度只改变远近', () => {
  const a = layoutStarMap([spec(5, 4, 100), spec(9, 4, 0)])
  const b = layoutStarMap([spec(5, 4, 0), spec(9, 4, 100)])
  const da = vecNormalize(byId(a, 5).position); const db = vecNormalize(byId(b, 5).position)
  expect(db.x).toBeCloseTo(da.x, 9); expect(db.y).toBeCloseTo(da.y, 9); expect(db.z).toBeCloseTo(da.z, 9)
  expect(vecLength(byId(b, 5).position)).toBeGreaterThan(vecLength(byId(a, 5).position))
})
it('单星团时位置等于固有方向 × 最小半径', () => {
  const out = layoutStarMap([spec(1, 4)])
  const expected = vecScale(clusterDirection(1), 4 + LAYOUT.homeStarRadius + LAYOUT.mapMinMargin)
  expect(out[0].position.x).toBeCloseTo(expected.x, 9)
  expect(out[0].position.y).toBeCloseTo(expected.y, 9)
  expect(out[0].position.z).toBeCloseTo(expected.z, 9)
})
it('rankClusters：热度降序，并列时 sort_order 降序、星球数降序、id 升序', () => {
  const c = [spec(3, 4, 5), spec(1, 4, 5), spec(2, 4, 9), spec(4, 4, 5)]
  c[0].sortOrder = 0; c[1].sortOrder = 2; c[1].planetCount = 7; c[3].sortOrder = 2
  expect(rankClusters(c).map(x => x.id)).toEqual([2, 1, 4, 3])
})
