// 屏幕拾取：把指针事件换算成「点中了哪个星球/星团」，
// 并判定一次按下-松开序列是点击还是拖拽。
// 屏幕坐标一律是像素，depth 是渲染深度（越小越靠前）。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { PICKING } from '../settings'

/** 屏幕上的可点对象：位置（像素）、渲染深度 */
export interface ScreenPoint {
  x: number
  y: number
  depth: number
}

/** 屏幕上的星球：id + 屏幕半径（像素） */
export interface PlanetScreen extends ScreenPoint {
  id: number
  radius: number
  /** 命中半径的下限（像素），缺省用 PICKING.planetMinPx */
  minRadius?: number
}

/** 屏幕上的星团：id + 轨道盘半径（像素，核心之外的可点范围） */
export interface ClusterScreen extends ScreenPoint {
  id: number
  radius: number
}

/** 拾取结果：点中的星球或星团；什么都没点中为 null */
export type Pick = { kind: 'planet'; id: number } | { kind: 'cluster'; id: number } | null

/**
 * 星球命中半径的下限（像素）：随所在星团的接近度从 planetMinFarPx（远离）过渡到 planetMinPx（贴近）；p 越界按 0 / 1 算
 */
export function planetMinHitRadius(proximity: number): number {
  const p = Math.min(1, Math.max(0, proximity))
  return PICKING.planetMinFarPx + (PICKING.planetMinPx - PICKING.planetMinFarPx) * p
}

/**
 * 指针在 (px, py) 时点中了什么。
 * 星球与星团核心都算候选，取离指针屏幕距离最近的：
 * - 星球的命中半径为 max(radius × planetScale + planetPadPx, minRadius)，minRadius 缺省是 planetMinPx；
 *   多个星球之间距离并列时取 depth 小者（更靠前）。
 * - 星团核心：到核心 ≤ clusterCorePx。星球与核心离指针一样近时星球优先（它画在核心前面）。
 * 一个候选都没有、指针又落在某个星团的轨道盘半径内：算点中该星团，多个取到核心最近者。都没有则返回 null。
 */
export function pickAt(
  px: number,
  py: number,
  planets: PlanetScreen[],
  clusters: ClusterScreen[],
): Pick {
  // 星球与星团核心都算候选，取离指针屏幕距离最近的。先遍历星球：都是星球时距离并列取 depth 小的（更靠前）
  let best: { kind: 'planet' | 'cluster'; id: number } | null = null
  let bestDist = Infinity
  let bestDepth = Infinity
  for (const p of planets) {
    const d = Math.hypot(px - p.x, py - p.y)
    const hitRadius = Math.max(p.radius * PICKING.planetScale + PICKING.planetPadPx, p.minRadius ?? PICKING.planetMinPx)
    if (d > hitRadius) {
      continue
    }
    if (best === null || d < bestDist || (d === bestDist && p.depth < bestDepth)) {
      best = { kind: 'planet', id: p.id }
      bestDist = d
      bestDepth = p.depth
    }
  }
  for (const c of clusters) {
    const d = Math.hypot(px - c.x, py - c.y)
    if (d > PICKING.clusterCorePx) {
      continue
    }
    // 要严格更近才替换：星球与核心离指针一样近时留下星球（它画在核心前面）——「并列时星球优先」是在这一行实现的
    if (best === null || d < bestDist) {
      best = { kind: 'cluster', id: c.id }
      bestDist = d
    }
  }
  if (best !== null) {
    return best
  }

  // 没有星球命中、也不在任何核心的命中半径内：落在轨道盘里算点中星团，多个取到核心最近的
  let bestCluster: ClusterScreen | null = null
  let bestClusterDist = Infinity
  for (const c of clusters) {
    const d = Math.hypot(px - c.x, py - c.y)
    if (d <= c.radius && d < bestClusterDist) {
      bestCluster = c
      bestClusterDist = d
    }
  }
  return bestCluster === null ? null : { kind: 'cluster', id: bestCluster.id }
}

/** 一次按下-松开序列的记录：按下的目标、当时指针与目标各自的屏幕位置 */
export interface PressedTarget {
  pick: Pick
  /** 按下时指针的屏幕坐标 */
  pointer: { x: number; y: number }
  /** 该目标在按下时的屏幕坐标 */
  object: { x: number; y: number }
}

/**
 * 判定按下-松开是否构成一次点击。
 * 指针位移按 pressed.pointer（按下时的指针位置）算，而不是按目标中心算——
 * 贴近时星球的可点半径至少 planetMinPx 像素（远离时也有 planetMinFarPx），而阈值只有 dragThresholdPx 像素，
 * 按目标中心算会让偏离中心较远的原地点击全部作废。
 * 指针位移或目标位移超过阈值、没有按下记录、目标已不存在，都返回 null。
 */
export function resolveClick(
  pressed: PressedTarget | null,
  pointerUp: { x: number; y: number },
  objectNow: { x: number; y: number } | null,
  thresholdPx: number = PICKING.dragThresholdPx,
): Pick | null {
  if (pressed === null || objectNow === null) {
    return null
  }
  const pointerMoved = Math.hypot(pointerUp.x - pressed.pointer.x, pointerUp.y - pressed.pointer.y)
  if (pointerMoved > thresholdPx) {
    return null
  }
  const objectMoved = Math.hypot(objectNow.x - pressed.object.x, objectNow.y - pressed.object.y)
  if (objectMoved > thresholdPx) {
    return null
  }
  return pressed.pick
}

/**
 * 球在屏幕上可见轮廓的半径（像素）：镜头离球心 depth（视图深度），球半径 radius（世界单位），
 * pixelsPerUnitAtDepth 是球心这个深度上每单位世界长度的像素数。
 * 球面比球心更靠近镜头，所以轮廓比「radius × pixelsPerUnitAtDepth」略大，镜头离得越近差得越多，
 * 很远时两者趋于相等。depth 不大于 radius（镜头在球里或球面上）时球占满整个视野，返回 Infinity。
 */
export function silhouetteRadius(radius: number, depth: number, pixelsPerUnitAtDepth: number): number {
  if (depth <= radius) return Infinity
  // 可见轮廓是一个锥面：锥的半角 α 满足 sin α = radius ÷ depth，屏幕半径按 焦距 × tan α 算，
  // 而焦距 = pixelsPerUnitAtDepth × depth，所以分子上要乘 depth
  return ((radius * depth) / Math.sqrt(depth * depth - radius * radius)) * pixelsPerUnitAtDepth
}

/**
 * 星团在屏幕上的可点半径（像素）：采样点的最大屏幕距离先封顶到 capPx，再保证不小于核心可见轮廓的半径 coreSilhouettePx。
 * 镜头比聚焦距离更近时核心在屏幕上比封顶值还大，不取较大者的话核心看得见的外圈点不下去。
 */
export function orbitDiscRadius(sampleMaxDistance: number, capPx: number, coreSilhouettePx: number): number {
  return Math.max(coreSilhouettePx, Math.min(sampleMaxDistance, capPx))
}

/**
 * 拖星球的落点：离指针 at 不超过 maxDistancePx（等于也算）的星团里离 at 最近的一个，
 * 屏幕距离并列时取 depth 小者（更靠前）。excludeClusterId 是被拖星球自己所在的星团，跳过；没有候选返回 null。
 */
export function pickDropTarget(
  at: { x: number; y: number },
  clusters: ClusterScreen[],
  excludeClusterId: number,
  maxDistancePx: number = PICKING.dropTargetPx
): number | null {
  let best: ClusterScreen | null = null
  let bestDistance = Infinity
  for (const cluster of clusters) {
    if (cluster.id === excludeClusterId) continue
    const distance = Math.hypot(at.x - cluster.x, at.y - cluster.y)
    if (distance > maxDistancePx) continue
    if (best === null || distance < bestDistance || (distance === bestDistance && cluster.depth < best.depth)) {
      best = cluster
      bestDistance = distance
    }
  }
  return best?.id ?? null
}
