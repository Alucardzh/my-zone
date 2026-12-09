import { describe, it, expect } from 'vitest'
import { hashUnit } from '../hash'
import { clusterDirection } from '../direction'
import { vecLength } from '../vec'

describe('hashUnit', () => {
  it('同样的输入得到同样的 [0,1) 内的数', () => {
    expect(hashUnit(7, 1)).toBe(hashUnit(7, 1))
    expect(hashUnit(7, 1)).not.toBe(hashUnit(7, 2))
  })
  it('结果落在 [0, 1) 区间内', () => {
    for (let i = 0; i < 100; i++) {
      const v = hashUnit(i, 3)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })
})

describe('clusterDirection', () => {
  it('方向是单位向量，同一个 id 结果相同', () => {
    const a = clusterDirection(7)
    expect(clusterDirection(7)).toEqual(a)
    expect(vecLength(a)).toBeCloseTo(1, 9)
  })
  it('上下半球都有足够多的星团，且互不相同', () => {
    const dirs = Array.from({ length: 200 }, (_, i) => clusterDirection(i + 1))
    expect(dirs.filter(d => d.y > 0.3).length).toBeGreaterThan(50)
    expect(dirs.filter(d => d.y < -0.3).length).toBeGreaterThan(50)
    expect(new Set(dirs.map(d => `${d.x},${d.y},${d.z}`)).size).toBe(200)
  })
})
