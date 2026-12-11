import { describe, it, expect } from 'vitest'
import { RENDER } from '../../settings'
import { particleBrightness, particlePhase, particleProgress, particleSpeed } from '../routeParticles'

describe('particleProgress', () => {
  it('时间为 0 时进度就是相位', () => {
    expect(particleProgress(0, 0.2, 0.25)).toBeCloseTo(0.25, 12)
  })
  it('按「时间 × 速度」从主星往星团核心推进', () => {
    expect(particleProgress(1, 0.25, 0)).toBeCloseTo(0.25, 12)
    expect(particleProgress(2, 0.25, 0)).toBeCloseTo(0.5, 12)
  })
  it('越过星团核心回到主星，循环往复', () => {
    expect(particleProgress(4, 0.25, 0)).toBeCloseTo(0, 12)
    expect(particleProgress(1, 0.3, 0.9)).toBeCloseTo(0.2, 12)
  })
  it('时间或相位为负时结果同样落在 [0, 1)', () => {
    for (const [time, speed, phase] of [[-1, 0.25, 0.1], [0, 0.25, -0.3], [-7.3, 0.11, -2.6]]) {
      const t = particleProgress(time, speed, phase)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(t).toBeLessThan(1)
    }
  })
})

describe('particlePhase', () => {
  it('同一条航线上的微粒等距排开，都在 [0, 1) 内', () => {
    const count = RENDER.routeParticlesPerRoute
    const phases = Array.from({ length: count }, (_, index) => particlePhase(index, count, 42)).sort((a, b) => a - b)
    const gap = 1 / count
    for (let i = 0; i < count; i++) {
      expect(phases[i]).toBeGreaterThanOrEqual(0)
      expect(phases[i]).toBeLessThan(1)
    }
    for (let i = 1; i < count; i++) expect(phases[i] - phases[i - 1]).toBeCloseTo(gap, 12)
    // 最后一颗绕回第一颗的间隔也一样
    expect(phases[0] + 1 - phases[count - 1]).toBeCloseTo(gap, 12)
  })
  it('相位只由序号和种子决定：同样的输入永远得到同样的相位', () => {
    expect(particlePhase(3, 6, 7)).toBe(particlePhase(3, 6, 7))
  })
  it('不同的航线从不同的位置出发：微粒不会在各条航线上排成一列', () => {
    const count = RENDER.routeParticlesPerRoute
    const starts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => particlePhase(0, count, seed)))
    expect(starts.size).toBeGreaterThan(1)
  })
})

describe('particleSpeed / particleBrightness', () => {
  it('没有热度的星团：微粒最慢，且暗到几乎看不见——但仍在流动、仍有一点亮', () => {
    expect(particleSpeed(0)).toBe(RENDER.routeParticleSpeedMin)
    expect(particleBrightness(0)).toBe(RENDER.routeParticleBrightnessMin)
    expect(RENDER.routeParticleSpeedMin).toBeGreaterThan(0)
    expect(RENDER.routeParticleBrightnessMin).toBeGreaterThan(0)
    expect(RENDER.routeParticleBrightnessMin).toBeLessThan(RENDER.routeParticleBrightnessMax * 0.1)
  })
  it('最热的星团：微粒最快、最亮', () => {
    expect(particleSpeed(1)).toBe(RENDER.routeParticleSpeedMax)
    expect(particleBrightness(1)).toBe(RENDER.routeParticleBrightnessMax)
  })
  it('速度与亮度都随热度占比线性升高', () => {
    expect(particleSpeed(0.5)).toBeCloseTo((RENDER.routeParticleSpeedMin + RENDER.routeParticleSpeedMax) / 2, 12)
    expect(particleBrightness(0.5)).toBeCloseTo(
      (RENDER.routeParticleBrightnessMin + RENDER.routeParticleBrightnessMax) / 2,
      12
    )
    expect(particleSpeed(0.2)).toBeLessThan(particleSpeed(0.8))
    expect(particleBrightness(0.2)).toBeLessThan(particleBrightness(0.8))
  })
})
