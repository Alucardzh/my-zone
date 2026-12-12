// 标注避让：决定屏幕上哪些标注这帧可见。
// 贪心放置：按放置顺序逐个尝试，与已放置矩形或障碍圆相交的让位给隐藏。
// 相切（边缘恰好碰到）按相交算——视觉上贴边已经分不清了。
// 另有标注 key 的两个纯函数（labelKey / parseLabelKey）：标注图层与它的目标之间靠 key 相认。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { LABELS } from '../settings'
import type { Pick } from './picking'

/** 标注候选：key 标识、(x, y) 为矩形中心的屏幕坐标（像素）、priority 高者优先显示 */
export interface LabelCandidate {
  key: string
  x: number
  y: number
  width: number
  height: number
  priority: number
  baseOpacity: number
  forced: boolean
  highlight: boolean
  /** 这条标注属于哪个星团（只有星团名带）：与它同属一个星团的星球不挡它，见 placeLabels */
  ownerClusterId?: number
}

/** 障碍圆：标注要让开的屏幕区域（如星球本体、星团核心） */
export interface Obstacle {
  x: number
  y: number
  radius: number
  /** 这个障碍是哪个星团里的星球（星团核心的障碍圆不带）：那个星团的星团名不让它，见 placeLabels */
  ownerClusterId?: number
}

/** 矩形障碍：盖在标注上面的一块 HUD 面板（画布坐标，像素） */
export interface RectObstacle {
  left: number
  top: number
  right: number
  bottom: number
}

/** 标注要让开的屏幕区域：障碍圆或矩形 */
export type LabelObstacle = Obstacle | RectObstacle

/** 布局结果：每个候选这帧是否可见 */
export interface LabelPlacement {
  key: string
  visible: boolean
}

/** 矩形范围（含避让边距） */
interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

/** 两个矩形是否相交（相切算相交） */
function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top
}

/**
 * 候选 c 的矩形 rect 是否被障碍 o 挡住（相切算相交）。
 * 障碍圆带着与 c 相同的 ownerClusterId 时不算：那是它自己星团里的星球——
 * 星团名只有核心正下方一个锚点，自己的星球公转经过时若也挡它，每转一圈名字就要消失一下
 */
function hitsObstacle(rect: Rect, c: LabelCandidate, o: LabelObstacle): boolean {
  if (!('radius' in o)) return rectsIntersect(rect, o)
  if (c.ownerClusterId !== undefined && c.ownerClusterId === o.ownerClusterId) return false
  return rectHitsCircle(rect, o.x, o.y, o.radius)
}

/** 矩形是否与圆相交：取矩形上离圆心最近的点（圆心钳制进矩形），距离 ≤ 半径即相交 */
function rectHitsCircle(r: Rect, cx: number, cy: number, radius: number): boolean {
  const nearestX = Math.min(r.right, Math.max(r.left, cx))
  const nearestY = Math.min(r.bottom, Math.max(r.top, cy))
  const dx = cx - nearestX
  const dy = cy - nearestY
  return dx * dx + dy * dy <= radius * radius
}

/**
 * 计算标注可见性。
 * 放置顺序：forced 的排最前，其余按 priority 降序，同分保持输入顺序
 * （Array.prototype.sort 本身稳定）；输出数组就是这个顺序。
 * 每个候选的矩形 = 以 (x, y) 为中心的 width × height，四周各外扩 padding。
 * 完全在视口外（连 forced 在内）不可见；forced 只要不完全出视口就可见，
 * 且它的矩形不记入「已放置」——只保证自己显示，不挤掉别的候选。
 * 非forced：与已放置矩形或任一障碍（圆、矩形都算，相切算相交）相交则隐藏，否则可见并记入已放置。
 * 例外只有一个：星团名（候选带 ownerClusterId）不让自己星团里的星球（障碍圆带同一个 ownerClusterId）；
 * 别的星团的星球、各星团的核心照旧挡它。星球名的候选不带 ownerClusterId，避让规则不变。
 */
export function placeLabels(
  candidates: LabelCandidate[],
  obstacles: LabelObstacle[],
  viewport: { width: number; height: number },
  padding: number = LABELS.padding,
): LabelPlacement[] {
  const order = [...candidates].sort((a, b) => {
    if (a.forced !== b.forced) {
      return a.forced ? -1 : 1
    }
    return b.priority - a.priority
  })

  const placed: Rect[] = []
  return order.map((c) => {
    const rect: Rect = {
      left: c.x - c.width / 2 - padding,
      right: c.x + c.width / 2 + padding,
      top: c.y - c.height / 2 - padding,
      bottom: c.y + c.height / 2 + padding,
    }
    // 完全在视口外：连 forced 也不显示
    if (rect.right < 0 || rect.left > viewport.width || rect.bottom < 0 || rect.top > viewport.height) {
      return { key: c.key, visible: false }
    }
    if (c.forced) {
      // 只保证自己显示，不参与避让、也不占用空间
      return { key: c.key, visible: true }
    }
    if (placed.some((r) => rectsIntersect(rect, r))) {
      return { key: c.key, visible: false }
    }
    if (obstacles.some((o) => hitsObstacle(rect, c, o))) {
      return { key: c.key, visible: false }
    }
    placed.push(rect)
    return { key: c.key, visible: true }
  })
}

/** 标注 key 指向的目标种类：与拾取结果 Pick 的 kind 是同一组取值（cluster = 星团，planet = 星球） */
export type LabelKind = NonNullable<Pick>['kind']

/**
 * 标注的 key：`cluster:<id>` / `planet:<id>`。标注图层按它认节点；
 * 标注上的悬停与按下交给 GalaxyView 时，再用 parseLabelKey 换回目标。
 */
export function labelKey(kind: LabelKind, id: number): string {
  return `${kind}:${id}`
}

// key 里的 id：十进制、不带前导零的正整数——与 labelKey 生成的写法完全一致。只认这一种写法，key 与目标才一一对应
const KEY_ID_PATTERN = /^[1-9]\d*$/

/**
 * 从标注 key 取回它指向的目标（与拾取结果同形）。
 * 格式不对——不是「种类:id」两段、种类不是 cluster / planet、id 不是正整数——返回 null。
 */
export function parseLabelKey(key: string): Pick | null {
  const separator = key.indexOf(':')
  if (separator < 0) return null
  const kind = key.slice(0, separator)
  const idText = key.slice(separator + 1)
  if ((kind !== 'cluster' && kind !== 'planet') || !KEY_ID_PATTERN.test(idText)) return null
  const id = Number(idText)
  // 超出安全整数范围的数取整后会变成别的 id：认不出来，也不把它当成另一个目标
  return Number.isSafeInteger(id) ? { kind, id } : null
}
