import { describe, it, expect } from 'vitest'
import { vec3, vecLength, vecNormalize, type Vec3 } from '../vec'
import { sphericalFromDirection, directionFromSpherical, shortestAngleDelta, clampPolar, offsetDirection } from '../spherical'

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

describe('offsetDirection', () => {
  const deg15 = (15 * Math.PI) / 180
  const expectSameDirection = (a: Vec3, b: Vec3) => {
    expect(a.x).toBeCloseTo(b.x, 12); expect(a.y).toBeCloseTo(b.y, 12); expect(a.z).toBeCloseTo(b.z, 12)
  }

  it('水平方向朝 +Y 转 15°：落在经过它和 +Y 的大圆上', () => {
    expectSameDirection(offsetDirection(vec3(1, 0, 0), deg15), vec3(Math.cos(deg15), Math.sin(deg15), 0))
  })
  it('任意方向转任意角度后长度仍是 1，且与原方向的夹角恰好是转过的角度', () => {
    for (const d of [vec3(0.3, 0.5, -0.81), vec3(-0.6, -0.2, 0.75), vec3(0.1, 0.9, 0.4), vec3(0, -0.3, 0.95)]) {
      const n = vecNormalize(d)
      for (const angle of [0.1, 0.5, 1.2, 2.5]) {
        const r = offsetDirection(n, angle)
        expect(vecLength(r)).toBeCloseTo(1, 12)
        expect(n.x * r.x + n.y * r.y + n.z * r.z).toBeCloseTo(Math.cos(angle), 12)
      }
    }
  })
  it('朝 +Y 转：不是竖直的方向转完 y 分量变大', () => {
    const n = vecNormalize(vec3(0.3, 0.5, -0.81))
    expect(offsetDirection(n, deg15).y).toBeGreaterThan(n.y)
  })
  it('方向竖直向下时改用 (1, 0, 0) 作基准', () => {
    expectSameDirection(offsetDirection(vec3(0, -1, 0), deg15), vec3(Math.sin(deg15), -Math.cos(deg15), 0))
  })
  it('角度为 0 时返回原方向', () => {
    const n = vecNormalize(vec3(0.3, 0.5, -0.81))
    expectSameDirection(offsetDirection(n, 0), n)
  })
  it('不修改入参', () => {
    const d = vec3(1, 0, 0)
    offsetDirection(d, deg15)
    expect(d).toEqual(vec3(1, 0, 0))
  })
})
