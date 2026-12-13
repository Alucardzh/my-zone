// DOM 瞄准框图层：快速定位锁定星球后，盖在它屏幕位置上的四个角括号与两行文字（星球名、主机名）。
// 这里只有 DOM：位置与分布半径由调用方每帧经 retarget 给（CSS 像素，与画布同原点），
// 本模块不碰 three.js、不依赖 Vue，也不注册任何鼠标监听——指针事件全部留给画布。
// 显隐动画（入场收拢、淡出）由 CSS transition 做：show / hide 只改 style，
// 每帧的 retarget 只写样式值、不建节点、不读布局（强制 reflow 只在 show 这条低频路径里）。

import { PICKING, RETICLE } from '../settings'

export interface Reticle {
  /** 出现：摆上文字（星球名 + 主机名），并重放入场收拢动画（从分布半径 × 2.2 收到分布半径） */
  show(name: string, host: string): void
  /** 每帧调用：瞄准框中心跟随 (x, y)，角括号的分布半径取 max(radiusPx × 1.25 + 4, sizePx / 2)（与星球可点半径同一公式） */
  retarget(x: number, y: number, radiusPx: number): void
  /** 淡出：fadeSeconds 后 DOM 收起来（display: none）；已经藏着时什么都不做 */
  hide(): void
  /** 释放：摘掉全部节点；之后这个实例不再使用 */
  dispose(): void
}

/** 角括号所在的角：L 形由 span 的两条 border 画（横边 + 竖边） */
type Corner = 'tl' | 'tr' | 'bl' | 'br'

/** 各角的 L 形由哪两条边画：两条都要给宽度，缺一条就只剩一段短线 */
const CORNER_BORDERS: Record<Corner, [string, string]> = {
  tl: ['left', 'top'],
  tr: ['right', 'top'],
  bl: ['left', 'bottom'],
  br: ['right', 'bottom'],
}

// 角括号 span 的公共样式：定位在瞄准框容器原点（位置全靠 transform）、按角画边框、不接指针事件
const CORNER_STYLE =
  'position:absolute;left:0;top:0;pointer-events:none;border-style:solid;border-width:0'

/**
 * createReticle 的根节点样式：盖在标注图层之上的绝对定位层。
 * z-index 高于标注图层（GalaxyView 的 labelHost 是 z-10，标注节点最高 z-[2]），
 * pointer-events 全程 none；初始 display: none——show 之前不渲染。
 */
const ROOT_STYLE = {
  position: 'absolute',
  left: '0',
  top: '0',
  pointerEvents: 'none',
  zIndex: '20',
  display: 'none',
} as const

// 入场收拢的起点倍数：括号分布半径先放到 spreadRadius × 2.2 再收拢（简报的 sizePx × 2.2 → sizePx，半径同比例）
const ENTER_START_SCALE = 2.2

export function createReticle(container: HTMLElement): Reticle {
  const color = RETICLE.color

  // 根节点：定位、显隐都写它。opacity 管淡出过渡，display 管彻底收起；
  // transform（中心跟随）不过渡——每帧 retarget 直接落位
  const root = document.createElement('div')
  const rootStyle = root.style
  for (const [key, value] of Object.entries(ROOT_STYLE)) {
    rootStyle.setProperty(key.replace(/[A-Z]/g, ch => `-${ch.toLowerCase()}`), value)
  }
  rootStyle.transition = `opacity ${RETICLE.fadeSeconds}s`
  rootStyle.opacity = '1'
  // 角括号的边框色继承这里
  rootStyle.color = color

  // 文字块：贴在框外右侧，两行——星球名在上、主机名在下
  const textBlock = document.createElement('div')
  textBlock.style.cssText =
    'position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;display:flex;flex-direction:column;gap:2px;padding-left:10px'
  const nameLabel = document.createElement('span')
  nameLabel.style.cssText = `font-size:${RETICLE.labelFontPx}px;line-height:1.2;font-weight:600;color:${color}`
  const hostLabel = document.createElement('span')
  hostLabel.style.cssText = `font-size:${RETICLE.sublabelFontPx}px;line-height:1.2;color:${color};opacity:0.8`
  textBlock.append(nameLabel, hostLabel)
  root.append(textBlock)

  // 四个角括号：位置全由 transform 给（retarget 每帧写 / show 的入场动画写）
  const corners: Record<Corner, HTMLElement> = {
    tl: createCorner(root, 'tl'),
    tr: createCorner(root, 'tr'),
    bl: createCorner(root, 'bl'),
    br: createCorner(root, 'br'),
  }

  // 角括号的分布半径（像素）：show 之后的第一帧 retarget 就会按公式覆盖，初值只是兜底
  let spreadRadius = RETICLE.sizePx / 2
  // 上一次写进 DOM 的值：没变就不写（retarget 每帧都来，多数帧其实没动）
  let drawnX = NaN
  let drawnY = NaN
  let drawnRadius = NaN
  // 入场收拢进行中：期间括号与文字的位置由收拢过渡在管，retarget 不去碰它们（只更新框心与分布半径）；
  // 收拢结束后的下一次 retarget 直接落位
  let entering = false
  // 入场收拢的计时器：到时撤掉括号与文字上的过渡，之后的每帧跟随才是直接落位
  let enterTimer: number | null = null
  // 淡出的计时器：到期才 display: none
  let fadeTimer: number | null = null
  // 根节点现在是否可见（display 非 none）：藏着时 retarget 不必写样式
  let visible = false
  let disposed = false

  container.append(root)

  return {
    show(name: string, host: string): void {
      if (disposed) return
      // 上一次淡出 / 入场还没走完就又 show：清掉两个计时器，别把新出现的框收走或提前撤过渡
      if (fadeTimer !== null) {
        window.clearTimeout(fadeTimer)
        fadeTimer = null
      }
      if (enterTimer !== null) {
        window.clearTimeout(enterTimer)
        enterTimer = null
      }

      // 文字只在 show 时改写（不是每帧）：变了才写 DOM
      if (nameLabel.textContent !== name) nameLabel.textContent = name
      if (hostLabel.textContent !== host) hostLabel.textContent = host

      // 上一次画的位置作废：收拢结束后下一次 retarget 必定重新落位
      drawnX = NaN
      drawnY = NaN
      drawnRadius = NaN

      // 入场动画重放：先把透明度与括号位置复位（无过渡地跳到收拢起点与全透明），
      // 强推一次同步布局让复位值落进 DOM，再挂上过渡收拢回来。
      // 这里的 void root.offsetWidth 是刻意的 reflow，只在 show 这种低频路径里做
      visible = true
      entering = true
      rootStyle.display = ''
      rootStyle.opacity = '0'
      setSpread(spreadRadius, null, true)
      void root.offsetWidth
      rootStyle.transition = `opacity ${RETICLE.fadeSeconds}s`
      rootStyle.opacity = '1'
      setSpread(spreadRadius, RETICLE.enterSeconds, false)
      // 收拢走完撤掉括号与文字的过渡：之后 retarget 的每帧跟随不再带 0.35 秒的拖尾
      enterTimer = window.setTimeout(() => {
        enterTimer = null
        entering = false
        endEnterTransition()
      }, RETICLE.enterSeconds * 1000)
    },

    retarget(x: number, y: number, radiusPx: number): void {
      if (disposed) return
      // 分布半径与星球可点半径同一公式（PICKING.planetScale / planetPadPx）：保证括号框住可点范围
      spreadRadius = Math.max(radiusPx * PICKING.planetScale + PICKING.planetPadPx, RETICLE.sizePx / 2)

      // 藏着时不写：位置留到 show 之后的下一次 retarget
      if (!visible) return

      // 框心跟随不在入场动画里（过渡只挂括号与文字，见 setSpread）：入场期间也直接落位——
      // 锁定建立时镜头正飞向星球，框心必须每帧跟上去，挡掉的话 show 后 0.35 秒内框心停在旧位置
      if (drawnX !== x || drawnY !== y) {
        drawnX = x
        drawnY = y
        rootStyle.transform = `translate3d(${x}px, ${y}px, 0)`
      }

      // 括号与文字只按分布半径摆放（中心由根节点的 transform 带），入场收拢期间位置由过渡在管、
      // 不碰；show 把 drawnRadius 复位成 NaN，收拢结束后的第一次 retarget 必定按当时的分布半径
      // 落位一次（收拢期间半径可能已经变过），之后值没变就不写
      if (!entering && drawnRadius !== spreadRadius) {
        drawnRadius = spreadRadius
        // 文字块贴在括号外右上：横着偏出分布半径，竖着抬到上缘
        textBlock.style.transform = `translate3d(${spreadRadius}px, ${-spreadRadius}px, 0)`
        placeCorners(spreadRadius)
      }
    },

    hide(): void {
      if (disposed || !visible) return
      visible = false
      entering = false
      rootStyle.opacity = '0'
      // 淡出走完再把 DOM 收起来；期间 retarget 不再写样式（visible 已为 false）
      fadeTimer = window.setTimeout(() => {
        fadeTimer = null
        rootStyle.display = 'none'
        endEnterTransition()
      }, RETICLE.fadeSeconds * 1000)
    },

    dispose(): void {
      if (disposed) return
      disposed = true
      if (enterTimer !== null) {
        window.clearTimeout(enterTimer)
        enterTimer = null
      }
      if (fadeTimer !== null) {
        window.clearTimeout(fadeTimer)
        fadeTimer = null
      }
      root.remove()
    },
  }

  // ============ 内部 ============

  /** 造一个角括号 span：两条 border 画 L 形，位置与朝向由 transform 定 */
  function createCorner(parent: HTMLElement, corner: Corner): HTMLElement {
    const span = document.createElement('span')
    span.style.cssText = CORNER_STYLE
    span.style.borderColor = color
    span.style.width = `${RETICLE.cornerLenPx}px`
    span.style.height = `${RETICLE.cornerLenPx}px`
    // L 形的两条边各给一个线宽，其余两边是 0（cssText 里统一置的）
    for (const side of CORNER_BORDERS[corner]) {
      span.style.setProperty(`border-${side}-width`, `${RETICLE.strokeWidthPx}px`)
    }
    parent.append(span)
    return span
  }

  /** 括号中心到框线所在处的退让：gap 是括号在角上的退让，half 是以括号中心定位补的半边长 */
  function innerOffset(radius: number): number {
    return radius - RETICLE.cornerGapPx - RETICLE.cornerLenPx / 2
  }

  /**
   * 把四个角括号摆到分布半径 radius 上（中心在原点，坐标 = 中心 ± 内退距离）。
   * 每帧的 retarget 走这条：不带过渡，直接落位。
   */
  function placeCorners(radius: number): void {
    const inner = innerOffset(radius)
    corners.tl.style.transform = `translate3d(${-inner}px, ${-inner}px, 0)`
    corners.tr.style.transform = `translate3d(${inner}px, ${-inner}px, 0)`
    corners.bl.style.transform = `translate3d(${-inner}px, ${inner}px, 0)`
    corners.br.style.transform = `translate3d(${inner}px, ${inner}px, 0)`
  }

  /**
   * 入场收拢的两段摆放：enter 为真时无过渡地跳到收拢起点（radius × ENTER_START_SCALE），
   * 为假时挂上 transform 过渡收回到 radius——先后各调一次即成收拢动画。
   * seconds 为 null 表示不过渡（enter=true 的复位段）。
   * 文字块跟着括号一起从起点飞回，收拢节奏一致。
   */
  function setSpread(radius: number, seconds: number | null, enter: boolean): void {
    const to = enter ? radius * ENTER_START_SCALE : radius
    const transition = seconds === null ? 'none' : `transform ${seconds}s ease-out`
    const inner = innerOffset(to)
    for (const corner of Object.values(corners)) {
      corner.style.transition = transition
    }
    textBlock.style.transition = transition
    // 收拢起点只到半径量级：括号中心退到 inner（框线所在处），文字块与 retarget 的落点同一约定
    //（贴在括号外右上：横着偏出分布半径 to、竖着抬到上缘）——两者不一致的话，
    // 收拢结束后的第一次 retarget 会把文字斜向弹开十几像素
    corners.tl.style.transform = `translate3d(${-inner}px, ${-inner}px, 0)`
    corners.tr.style.transform = `translate3d(${inner}px, ${-inner}px, 0)`
    corners.bl.style.transform = `translate3d(${-inner}px, ${inner}px, 0)`
    corners.br.style.transform = `translate3d(${inner}px, ${inner}px, 0)`
    textBlock.style.transform = `translate3d(${to}px, ${-to}px, 0)`
  }

  /** 撤掉括号与文字上的过渡：之后的位置写入都是直接落位 */
  function endEnterTransition(): void {
    for (const corner of Object.values(corners)) {
      corner.style.transition = 'none'
    }
    textBlock.style.transition = 'none'
  }
}
