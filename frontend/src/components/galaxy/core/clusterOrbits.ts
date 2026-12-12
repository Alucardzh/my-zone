// 星团内轨道：给一个星团里的星球排环、排槽位、算半径。
// 热度越高的星球排得越靠前，分到越靠内（越近核心）的环。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { LAYOUT, ORBIT } from '../settings'
import { decayHeat } from './heat'

/** 一整圈的弧度 */
const FULL_TURN = Math.PI * 2

/** 把角度折算到 [0, 2π)：奇数环反转，公转角会变成负的，也落回这一圈里 */
function wrapAngle(angle: number): number {
  return ((angle % FULL_TURN) + FULL_TURN) % FULL_TURN
}

/** 参与排序的星球输入：热度与热度时间戳来自数据层，sortOrder 是后端给定的稳定次序 */
export interface PlanetRankInput {
  id: number
  heat: number
  heatAt: number | null
  sortOrder: number
}

/**
 * 按折算后的热度给星球排序：热度高的排前面（分内环）。
 * 并列时 sortOrder 降序（后端给的次序优先），再并列 id 升序保证确定性
 * （id 随创建顺序递增，也就是设计文档里说的「再按创建时间」：早创建的在前）。
 * 返回新数组，不修改入参。
 */
export function rankPlanets(planets: PlanetRankInput[], now: number): PlanetRankInput[] {
  const withDecayed = planets.map(p => ({
    planet: p,
    decayed: decayHeat(p.heat, p.heatAt, now),
  }))
  withDecayed.sort((x, y) => {
    if (y.decayed !== x.decayed) return y.decayed - x.decayed
    if (y.planet.sortOrder !== x.planet.sortOrder) return y.planet.sortOrder - x.planet.sortOrder
    return x.planet.id - y.planet.id
  })
  return withDecayed.map(e => e.planet)
}

/** 某一环能容纳多少颗星球：内环 6 颗起步，每往外一环多 4 颗 */
export function ringCapacity(ring: number): number {
  return LAYOUT.ringCapacityBase + ring * LAYOUT.ringCapacityStep
}

/**
 * 把 count 颗星球按环容量从内往外装，返回每环实际分到的颗数。
 * 最后一环通常装不满，颗数就是剩余的真实数量。
 */
export function packRings(count: number): number[] {
  const rings: number[] = []
  let remaining = count
  let ring = 0
  while (remaining > 0) {
    const size = Math.min(ringCapacity(ring), remaining)
    rings.push(size)
    remaining -= size
    ring++
  }
  return rings
}

/** 一颗星球在星团里分到的轨道槽位 */
export interface OrbitSlot {
  id: number
  /** 环序号，0 = 最内环 */
  ring: number
  /** 星球在该环里从 0 开始的序号 */
  slot: number
  /** 该环实际分到的星球数（取自 packRings，不是环容量） */
  slots: number
  /** 轨道角（弧度） */
  angle: number
}

/**
 * 某个槽位的基础轨道角（弧度）：环内按该环的实际颗数均匀铺开，相邻两环的起始角再错开 ORBIT.ringPhaseOffset，
 * 避免上下两环的星球连成一条直线。
 * 建节点时把它记在节点上，重建时 carryOrbitPhase 用「公转角 − 它」算这颗星球相对槽位转过了多少。
 */
export function slotAngle(slot: number, slots: number, ring: number): number {
  return (slot / slots) * 2 * Math.PI + ring * ORBIT.ringPhaseOffset
}

/**
 * 按给定顺序（应当先用 rankPlanets 排好）从内环往外填轨道。
 * slots 是该环的实际颗数，所以没填满的环也按实际颗数均匀铺开。
 */
export function assignOrbits(ids: number[]): OrbitSlot[] {
  const rings = packRings(ids.length)
  const slots: OrbitSlot[] = []
  let cursor = 0
  for (let ring = 0; ring < rings.length; ring++) {
    const count = rings[ring]
    for (let slot = 0; slot < count; slot++) {
      slots.push({
        id: ids[cursor],
        ring,
        slot,
        slots: count,
        angle: slotAngle(slot, count, ring),
      })
      cursor++
    }
  }
  return slots
}

/** 重建之前一颗星球在轨道上的记录，按星团分开收集 */
export interface OrbitHistory {
  id: number
  /** 所在的环 */
  ring: number
  /** 建它时所在槽位的基础角（弧度） */
  slotAngle: number
  /** 重建那一刻的公转角（弧度） */
  orbitAngle: number
}

/**
 * 跨重建保留公转相位：按新的轨道槽位算出每颗星球的初始公转角（弧度），返回值与 next 一一对应、顺序相同。
 * 公转角是每帧累加的量，能带走的只有「相对槽位转过了多少」：delta =（旧 orbitAngle − 旧 slotAngle）折算到 [0, 2π)。
 * - 之前就在同一个环里（不管槽位变没变）：新 angle + 它自己的 delta。与旧角度是同一个角度，只差 2π 的整数倍
 *   和浮点舍入——星球停在原处；槽位往后挪了的，相对槽位转过的量也不变。是不是「留下来」只看环：
 *   同一环里角速度相同，星球之间的相对角度永远不变，各带各的 delta 不会走散。
 * - 这个环的新来者（old 里没有它，或者它之前在别的环）：新 angle + 这个环的参考 delta。参考值按顺序找：
 *   先取留下来的（之前就在这个环里）星球里 id 最小的一颗的 delta；一颗都没有，再取新来者里有旧记录的
 *   （从别的环挤过来的）里 id 最小的一颗的 delta；都没有取 0。
 *   新来者带着自己的 delta（或取 0）会永远叠在别人旁边转；跟着本环的星球走，整环才保持均匀——
 *   整环都是新来者时它们跟着其中 id 最小的一颗，彼此仍按槽位铺开。
 * old 是本星团的旧记录：从别的星团拖过来的星球在这里没有旧记录，按新来的算。
 * 旧记录里有、next 里没有的星球（删掉了、拖去别的星团了）不考虑。
 */
export function carryOrbitPhase(old: OrbitHistory[], next: OrbitSlot[]): number[] {
  const previousById = new Map(old.map(record => [record.id, record] as const))
  const deltaOf = (record: OrbitHistory): number => wrapAngle(record.orbitAngle - record.slotAngle)
  /** 某个顺位上目前 id 最小的那一颗的 delta；来了 id 更小的就换掉 */
  const lowest = (current: { id: number; delta: number } | undefined, record: OrbitHistory) =>
    current && current.id < record.id ? current : { id: record.id, delta: deltaOf(record) }
  // 参考值的两个顺位各自按环记：stayers 是留下来的，arrivers 是有旧记录的新来者。
  // 只看 next 里这个环的星球，不依赖 next 的顺序
  const stayers = new Map<number, { id: number; delta: number }>()
  const arrivers = new Map<number, { id: number; delta: number }>()
  for (const slot of next) {
    const previous = previousById.get(slot.id)
    if (!previous) continue
    const rank = previous.ring === slot.ring ? stayers : arrivers
    rank.set(slot.ring, lowest(rank.get(slot.ring), previous))
  }

  return next.map(slot => {
    const previous = previousById.get(slot.id)
    // 之前就在这个环里：带着自己的相位，槽位挪没挪都一样
    if (previous && previous.ring === slot.ring) {
      return slot.angle + deltaOf(previous)
    }
    // 新来者：落在所在环的参考相位上
    return slot.angle + (stayers.get(slot.ring)?.delta ?? arrivers.get(slot.ring)?.delta ?? 0)
  })
}

/**
 * 某一环的公转角速度（弧度/秒，带方向）：偶数环正转、奇数环反转，越靠外转得越慢——
 * 第 n 环 = ORBIT.orbitBaseSpeed ÷ (1 + n × ORBIT.orbitRingSlowdown)，奇数环再乘 −1
 */
export function orbitSpeedFor(ring: number): number {
  const direction = ring % 2 === 0 ? 1 : -1
  return (ORBIT.orbitBaseSpeed / (1 + ring * ORBIT.orbitRingSlowdown)) * direction
}

/** 某一环的轨道半径；spread 缩放整个星团的展开程度 */
export function ringRadius(ring: number, spread: number): number {
  return (LAYOUT.ringBase + ring * LAYOUT.ringGap) * spread
}

/** 星团半径：最外环半径（满展开）加上一圈余量；没有星球时给一个占位半径 */
export function clusterRadius(planetCount: number): number {
  if (planetCount === 0) {
    return LAYOUT.emptyClusterRadius
  }
  const rings = packRings(planetCount)
  const outerRing = rings.length - 1
  return ringRadius(outerRing, 1) + LAYOUT.clusterMargin
}

/** 星团核心半径：随星球数缓慢变大，到封顶值为止 */
export function coreRadius(planetCount: number): number {
  return LAYOUT.coreBaseRadius + LAYOUT.coreGrowthPerPlanet * Math.min(planetCount, LAYOUT.coreGrowthCap)
}
