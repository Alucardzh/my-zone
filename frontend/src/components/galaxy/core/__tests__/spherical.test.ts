import { describe, it, expect } from 'vitest'
import { vec3, vecNormalize } from '../vec'
import { sphericalFromDirection, directionFromSpherical, shortestAngleDelta, clampPolar } from '../spherical'

describe('sphericalFromDirection / directionFromSpherical', () => {
  it('方向与球坐标互逆', () => {
    for (const d of [vec3(0, 1, 0), vec3(0, -1, 0), vec3(1, 0, 0), vec3(0.3, 0.5, -0.81)]) {
      const n = vecNormalize(d)
      const r = directionFromSpherical(sphericalFromDirection(n))
      expect(r.x).toBeCloseTo(n.x, 9); expect(r.y).toBeCloseTo(n.y, 9); expect(r.z).toBeCloseTo(n.z, 9)
    }
  })
  it('正上方的极角为 0', () => expect(sphericalFromDirection(vec3(0, 1, 0)).polar).toBeCloseTo(0))
})

describe('shortestAngleDelta', () => {
  it('最短角差落在 (−π, π]', () => {
    expect(shortestAngleDelta(0.1, -0.1)).toBeCloseTo(-0.2)
    expect(shortestAngleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6)
  })
})

describe('clampPolar', () => {
  it('极角被限制在 8°–172°', () => {
    expect(clampPolar(0)).toBeCloseTo((8 * Math.PI) / 180)
    expect(clampPolar(Math.PI)).toBeCloseTo((172 * Math.PI) / 180)
  })
})
