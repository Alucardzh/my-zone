// 标注避让：决定屏幕上哪些标注这帧可见。
// 贪心放置：按放置顺序逐个尝试，与已放置矩形或障碍圆相交的让位给隐藏。
// 相切（边缘恰好碰到）按相交算——视觉上贴边已经分不清了。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { LABELS } from '../settings'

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
}

/** 障碍圆：标注要让开的屏幕区域（如星球本体） */
export interface Obstacle {
  x: number
  y: number
  radius: number
}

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
 * 非forced：与已放置矩形或任一障碍圆相交则隐藏，否则可见并记入已放置。
 */
export function placeLabels(
  candidates: LabelCandidate[],
  obstacles: Obstacle[],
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
    if (obstacles.some((o) => rectHitsCircle(rect, o.x, o.y, o.radius))) {
      return { key: c.key, visible: false }
    }
    placed.push(rect)
    return { key: c.key, visible: true }
  })
}
