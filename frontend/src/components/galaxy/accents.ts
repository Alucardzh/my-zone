// 星团主色的唯一定义：星图场景与侧边栏都从这里取。
// 一个分类的颜色只由它自己的 id 决定——与其他分类是否存在、排在第几位都无关，
// 所以隐藏、新增、删除分类都不会让别的星团换色。

import { hashUnit } from './core/hash'

export const ACCENTS = ['#f59e0b', '#38bdf8', '#a78bfa', '#f472b6', '#34d399', '#fb7185', '#60a5fa', '#facc15']

/** 分类 id → 主色（#rrggbb）：把 id 确定性地哈希到 [0, 1)，再等分到八种颜色 */
export const accentForCategory = (id: number): string =>
  ACCENTS[Math.floor(hashUnit(id, 7) * ACCENTS.length) % ACCENTS.length]
