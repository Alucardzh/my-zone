// 闲置巡航的判定纯函数（阶段 4，设计 §5.13）：状态机的「该不该进入」部分。
// 有对话框或右键菜单打开、编辑模式开启、搜索框有内容、有锁定的星球、指针正按着——都不进入；
// 闲置满 FORM.idleSeconds 才进入。本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { FORM } from '../settings'

/** 巡航的阻塞条件：任一为真时不进入（§5.13 第 3 条） */
export interface CruiseBlockers {
  editMode: boolean
  hasSearchQuery: boolean
  hasLockedPlanet: boolean
  menuOpen: boolean
  pointersDown: boolean
}

/** 闲置了 idleSeconds 秒、且没有阻塞时进入巡航（阈值含边界：恰好满时长就算） */
export function shouldEnterCruise(idleSeconds: number, blockers: CruiseBlockers, thresholdSeconds: number = FORM.idleSeconds): boolean {
  if (idleSeconds < thresholdSeconds) return false
  return !(
    blockers.editMode ||
    blockers.hasSearchQuery ||
    blockers.hasLockedPlanet ||
    blockers.menuOpen ||
    blockers.pointersDown
  )
}
