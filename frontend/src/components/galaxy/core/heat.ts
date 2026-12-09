// 热度折算纯函数：把「上次点击到现在」的时长折算进热度，
// 供星图布局决定星球到星团核心的距离（常点的星球更靠近中心）。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { HEAT_HALF_LIFE_DAYS } from '../settings'

// 毫秒/天：时间单位换算常量，非可调数值
const MS_PER_DAY = 86_400_000

/**
 * 热度折算：heat × 0.5^(距上次点击天数 / 半衰期天数)
 *
 * @param heat   原始热度
 * @param heatAt 上次点击时间戳（毫秒）；null / undefined 表示从未点击，不衰减
 * @param now    当前时间戳（毫秒）
 * @returns 折算后的热度；时间戳在未来（时钟偏差）时按 0 天计算，热度不变
 */
export function decayHeat(
  heat: number,
  heatAt: number | null | undefined,
  now: number,
): number {
  if (heatAt === null || heatAt === undefined) {
    return heat
  }
  const elapsedDays = Math.max(0, now - heatAt) / MS_PER_DAY
  // 0.5 即「半衰」：每过一个半衰期，热度乘一次 0.5
  return heat * Math.pow(0.5, elapsedDays / HEAT_HALF_LIFE_DAYS)
}

/**
 * 点击后的热度 = 原热度折算到当前，再累加本次点击产生的 1 分
 */
export function heatAfterClick(
  heat: number,
  heatAt: number | null | undefined,
  now: number,
): number {
  return decayHeat(heat, heatAt, now) + 1
}

// 时区后缀：Z/z，或 ±HH:MM / ±HHMM（ASCII 的 + 和 -）
const TZ_SUFFIX_RE = /(?:[Zz]|[+-]\d{2}:?\d{2})$/

/**
 * 解析后端返回的 heat_at 时间戳为毫秒时间戳。
 * 不带时区后缀的字符串按 UTC 兜底（后端正常返回的是带 +08:00 的时间戳）；
 * 空值或解析不出来（NaN）时返回 null，不让 NaN 流进热度折算。
 */
export function parseHeatAt(value: string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const normalized = TZ_SUFFIX_RE.test(value) ? value : value + 'Z'
  const parsed = Date.parse(normalized)
  return Number.isNaN(parsed) ? null : parsed
}
