// 搜索脉冲（阶段 5，设计 §5.9-7）：开始搜索与定位时，从目标处荡出一圈雷达波。
// DOM 层（CSS 圆环动画）而不是 shader——便宜、与瞄准框图层同一坐标口径、不挡点击。
// 结构与 Reticle 同模式：createXxx(container) → 方法 → dispose 摘除。

export interface ReticlePulse {
  /** 在画布坐标 (x, y) 荡出一组雷达波（默认品牌绿；定位时可用目标的主色） */
  pulseAt(x: number, y: number, color?: string): void
  /** 摘除全部节点与容器 */
  dispose(): void
}

import { PULSE } from '../settings'

export function createReticlePulse(container: HTMLElement): ReticlePulse {
  const root = document.createElement('div')
  root.style.cssText =
    'position:absolute;inset:0;pointer-events:none;z-index:21;overflow:hidden;'
  container.appendChild(root)

  // 波的样式只插一次（多次 pulseAt 复用同一份 keyframes）
  const style = document.createElement('style')
  style.textContent = `@keyframes starmap-pulse-ring {
    0% { transform: scale(0.2); opacity: 1; }
    100% { transform: scale(1); opacity: 0; }
  }`
  root.appendChild(style)

  return {
    /** 荡出一组波：rings 圈、第二圈起错开 0.15s；动画结束自清节点 */
    pulseAt(x: number, y: number, color: string = PULSE.color): void {
      if (document.hidden) return // 后台页面看不见，不堆 DOM
      for (let ring = 0; ring < PULSE.rings; ring++) {
        const el = document.createElement('div')
        const size = PULSE.maxRadiusPx * 2
        el.style.cssText = [
          'position:absolute',
          `left:${x - PULSE.maxRadiusPx}px`,
          `top:${y - PULSE.maxRadiusPx}px`,
          `width:${size}px`,
          `height:${size}px`,
          `border:2px solid ${color}`,
          'border-radius:50%',
          `animation:starmap-pulse-ring ${PULSE.durationSeconds}s ease-out ${ring * 0.15}s forwards`,
          'opacity:0',
        ].join(';')
        // 动画结束后自清（时长 + 延迟 + 余量）
        const ttl = (PULSE.durationSeconds + ring * 0.15) * 1000 + 200
        window.setTimeout(() => el.remove(), ttl)
        root.appendChild(el)
      }
    },

    dispose(): void {
      root.remove()
    },
  }
}
