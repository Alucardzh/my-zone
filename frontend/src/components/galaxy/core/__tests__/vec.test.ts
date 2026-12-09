import { describe, it, expect } from 'vitest'
import {
  vec3,
  vecLength,
  vecDistance,
  vecNormalize,
  vecScale,
  vecAdd,
  vecSub,
  vecDot,
  vecLerp,
} from '../vec'

describe('vec3 / vecLength', () => {
  it('vec3 构造出带 x/y/z 的对象', () => {
    expect(vec3(1, 2, 3)).toEqual({ x: 1, y: 2, z: 3 })
  })
  it('vecLength 是各分量平方和的平方根', () => {
    expect(vecLength(vec3(3, 0, 4))).toBe(5)
    expect(vecLength(vec3(0, 0, 0))).toBe(0)
  })
})

describe('vecDistance', () => {
  it('两点间距按分量差计算', () => {
    expect(vecDistance(vec3(1, 1, 1), vec3(4, 5, 1))).toBe(5)
    expect(vecDistance(vec3(2, 3, 4), vec3(2, 3, 4))).toBe(0)
  })
})

describe('vecNormalize', () => {
  it('单位化后长度为 1，方向不变', () => {
    expect(vecNormalize(vec3(3, 0, 4))).toEqual({ x: 0.6, y: 0, z: 0.8 })
  })
  it('零向量返回 (0, 1, 0)，不产生 NaN', () => {
    expect(vecNormalize(vec3(0, 0, 0))).toEqual({ x: 0, y: 1, z: 0 })
  })
})

describe('vecScale / vecAdd / vecSub / vecDot', () => {
  it('vecScale 按标量缩放各分量', () => {
    expect(vecScale(vec3(1, -2, 3), 2)).toEqual({ x: 2, y: -4, z: 6 })
  })
  it('vecAdd 逐分量相加', () => {
    expect(vecAdd(vec3(1, 2, 3), vec3(10, 20, 30))).toEqual({ x: 11, y: 22, z: 33 })
  })
  it('vecSub 逐分量相减', () => {
    expect(vecSub(vec3(10, 20, 30), vec3(1, 2, 3))).toEqual({ x: 9, y: 18, z: 27 })
  })
  it('vecDot 是逐分量乘积之和', () => {
    expect(vecDot(vec3(1, 2, 3), vec3(4, 5, 6))).toBe(32)
  })
})

describe('vecLerp', () => {
  const a = vec3(0, 10, 100)
  const b = vec3(10, 20, 200)
  it('t = 0 时等于起点 a', () => {
    expect(vecLerp(a, b, 0)).toEqual({ x: 0, y: 10, z: 100 })
  })
  it('t = 1 时等于终点 b', () => {
    expect(vecLerp(a, b, 1)).toEqual({ x: 10, y: 20, z: 200 })
  })
  it('t = 0.5 是中点', () => {
    expect(vecLerp(a, b, 0.5)).toEqual({ x: 5, y: 15, z: 150 })
  })
})

describe('纯函数约定：返回新对象，不修改入参', () => {
  it('运算后原向量保持不变', () => {
    const a = vec3(3, 0, 4)
    const b = vec3(1, 1, 1)
    vecNormalize(a)
    vecScale(a, 2)
    vecAdd(a, b)
    vecSub(a, b)
    vecLerp(a, b, 0.5)
    expect(a).toEqual({ x: 3, y: 0, z: 4 })
    expect(b).toEqual({ x: 1, y: 1, z: 1 })
  })
})
