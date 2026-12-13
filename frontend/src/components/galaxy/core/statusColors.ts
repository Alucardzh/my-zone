// 连接状态圆点的配色（Tailwind 类名）：GalaxyView 的图例与悬浮提示、Header 的结果列表共用这一份。
// 此前 Header 与 GalaxyView 各有一份逐值相同的手抄副本（Task 5 审查 Minor ①），提成常量后两处同源。
// 注意与 settings.ts 的 PLANET_STATUS 是两套：那是三维渲染用的数值配色（球体颜色 / 自发光 / 光晕），不合并它。

import { ConnectionStatus } from '@/types'

/** 连接状态 → 状态圆点的 Tailwind 类名（五种状态，图例的展示顺序即这里的键序） */
export const STATUS_DOT: Record<ConnectionStatus, string> = {
  [ConnectionStatus.UNTESTED]: 'bg-slate-400',
  [ConnectionStatus.CHECKING]: 'bg-amber-400 animate-pulse',
  [ConnectionStatus.AVAILABLE]: 'bg-emerald-400',
  [ConnectionStatus.BACKUP_AVAILABLE]: 'bg-emerald-400 ring-2 ring-sky-400',
  [ConnectionStatus.UNAVAILABLE]: 'bg-slate-600'
}
