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
}

/** 屏幕上的星团：id + 轨道盘半径（像素，核心之外的可点范围） */
export interface ClusterScreen extends ScreenPoint {
  id: number
  radius: number
}

/** 拾取结果：点中的星球或星团；什么都没点中为 null */
export type Pick = { kind: 'planet'; id: number } | { kind: 'cluster'; id: number } | null

/**
 * 指针在 (px, py) 时点中了什么。
 * 先看星球（优先于星团）：命中半径为 max(radius × planetScale + planetPadPx, planetMinPx)，
 * 多个命中取屏幕距离最小者，距离并列取 depth 小者（更靠前）。
 * 没有星球命中再看星团：到核心 ≤ clusterCorePx，或落在轨道盘半径内；
 * 多个命中取到核心最近者。都没有则返回 null。
 */
export function pickAt(
  px: number,
  py: number,
  planets: PlanetScreen[],
  clusters: ClusterScreen[],
): Pick {
  let bestPlanet: PlanetScreen | null = null
  let bestPlanetDist = Infinity
  for (const p of planets) {
    const d = Math.hypot(px - p.x, py - p.y)
    const hitRadius = Math.max(p.radius * PICKING.planetScale + PICKING.planetPadPx, PICKING.planetMinPx)
    if (d > hitRadius) {
      continue
    }
    if (bestPlanet === null || d < bestPlanetDist || (d === bestPlanetDist && p.depth < bestPlanet.depth)) {
      bestPlanet = p
      bestPlanetDist = d
    }
  }
  if (bestPlanet !== null) {
    return { kind: 'planet', id: bestPlanet.id }
  }

  let bestCluster: ClusterScreen | null = null
  let bestClusterDist = Infinity
  for (const c of clusters) {
    const d = Math.hypot(px - c.x, py - c.y)
    if (d > PICKING.clusterCorePx && d > c.radius) {
      continue
    }
    if (d < bestClusterDist) {
      bestCluster = c
      bestClusterDist = d
    }
  }
  if (bestCluster !== null) {
    return { kind: 'cluster', id: bestCluster.id }
  }
  return null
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
 * 可点半径至少 planetMinPx 像素而阈值只有 dragThresholdPx 像素，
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
