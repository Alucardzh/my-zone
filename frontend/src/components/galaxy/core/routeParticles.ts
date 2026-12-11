// 航线微粒的纯计算：每条航线上微粒的相位、沿航线的进度，以及随热度占比变化的速度与亮度。
// 微粒的相位按序号与种子确定性地算（种子的相位永远相同），不用随机数。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { RENDER } from '../settings'
import { hashUnit } from './hash'

// 相位偏移用的 hashUnit salt：只要与布局用的 1、2 和主色用的 7 错开就行，本身没有含义
const PHASE_SALT = 31

/**
 * 某条航线上第 index 颗微粒的相位（占航线的比例，0–1）：一条航线上的 count 颗微粒等距排开，
 * 各条航线再按 seed（星团 id）整体错开一段，不同航线的微粒不会排成一列。
 */
export function particlePhase(index: number, count: number, seed: number): number {
  return (((index / count + hashUnit(seed, PHASE_SALT)) % 1) + 1) % 1
}

/**
 * 微粒沿航线的进度（0 = 主星，1 = 星团核心）：按「时间 × 速度 + 相位」推进，
 * 到头回到主星，循环往复。speed 是每秒走完航线的比例；结果落在 [0, 1)。
 */
export function particleProgress(time: number, speed: number, phase: number): number {
  return (((time * speed + phase) % 1) + 1) % 1
}

/** 微粒的速度（每秒走完航线的比例）：没有热度的航线取下限，随热度占比线性升到上限 */
export function particleSpeed(heatShare: number): number {
  return RENDER.routeParticleSpeedMin + (RENDER.routeParticleSpeedMax - RENDER.routeParticleSpeedMin) * heatShare
}

/** 微粒的亮度（星团主色乘上的系数）：没有热度的航线极暗，随热度占比线性升到上限 */
export function particleBrightness(heatShare: number): number {
  return (
    RENDER.routeParticleBrightnessMin + (RENDER.routeParticleBrightnessMax - RENDER.routeParticleBrightnessMin) * heatShare
  )
}
