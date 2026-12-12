// DOM 标注图层：在画布上方摆星团与星球的名字。
// 这里只有 DOM：节点由 sync 按 key 增删改，位置、优先级与显隐由调用方每帧给的 LabelFrame 决定，
// 本模块不碰 three.js、不依赖 Vue。哪些标注这帧显示用 core/labelLayout 的 placeLabels，淡入淡出由图层自己做。
// 悬停与按下不在这里处理，只带着 key 转给 onHover / onPointerDown——标注等同它的目标，判定都在 GalaxyView。

import { LABELS } from '../settings'
import { placeLabels, type LabelCandidate, type LabelObstacle } from '../core/labelLayout'

/** 图层里的一条标注（sync 的输入）：key 形如 cluster:3 / planet:12；detail 是星团的星球数，accent 是星团主色 */
export interface LabelItem {
  key: string
  kind: 'cluster' | 'planet'
  text: string
  detail?: string
  accent?: string
}

/** 一帧里一条标注的摆法（update 的输入）：(x, y) 是标注顶边中点的锚点（画布坐标，CSS 像素） */
export interface LabelFrame {
  key: string
  x: number
  y: number
  priority: number
  baseOpacity: number
  forced: boolean
  highlight: boolean
  // 这条标注属于哪个星团（只有星团名带）：与它同属一个星团的星球不挡它，见 core/labelLayout.ts 的 placeLabels
  ownerClusterId?: number
}

/** 图层里的一个节点 */
interface LabelNode {
  el: HTMLElement
  // 改写文字 / 星球数 / 圆点颜色时要用的子元素（按种类，没有的为 null）
  name: HTMLElement
  count: HTMLElement | null
  dot: HTMLElement | null
  // 已经写进去的文字、星球数、圆点颜色（没有的记空串）：变了才改写 DOM
  text: string
  detail: string
  accent: string
  // sync 之后量的尺寸（像素）：避让时的矩形用它，每帧不再读布局
  width: number
  height: number
  // 当前不透明度与目标值：每帧按 LABELS.fadeRate 线性逼近
  opacity: number
  target: number
  // 这一帧的帧与它的基础不透明度；没有帧时 frame 为 null
  frame: LabelFrame | null
  baseOpacity: number
  // 上一次写进 DOM 的值：没变就不写
  drawnX: number
  drawnY: number
  drawnOpacity: number
  highlight: boolean
  forced: boolean
  visible: boolean
}

// 两种标注共用的外层类。left-0 top-0 加 transform 定位，横向居中交给 translateX(-50%)——
// 不拿缓存的宽度去减：字体加载前后文字宽度会变，减出来的位置会错。
// 末尾那条：宿主带 group，手势进行中带 data-gesture="active"，这时标注不接指针事件（光标与悬停都交给画布）
const BASE_CLASS =
  'pointer-events-auto absolute left-0 top-0 flex touch-none cursor-pointer select-none whitespace-nowrap leading-4 group-data-[gesture=active]:pointer-events-none'
// 节点带 group、data-highlight="true" 时子元素的文字换成主色
const HIGHLIGHT_TEXT_CLASS = 'group-data-[highlight=true]:text-[color:var(--primary-400)]'
// 高亮时的边框色（主色的一半透明度）
const HIGHLIGHT_BORDER_CLASS = 'data-[highlight=true]:border-[color:rgb(99_183_116_/_0.5)]'
// 星团标注：节点不截断，只有名称的 span 截断——圆点和星球数始终可见
const CLUSTER_CLASS = `${BASE_CLASS} group items-center gap-[5px] rounded-full border border-white/10 bg-[#0a0f1c]/70 px-2 py-0.5 backdrop-blur-sm ${HIGHLIGHT_BORDER_CLASS}`
const CLUSTER_DOT_CLASS = 'size-1.5 shrink-0 rounded-full'
const CLUSTER_NAME_CLASS = `min-w-0 truncate font-medium text-slate-100 ${HIGHLIGHT_TEXT_CLASS}`
const CLUSTER_COUNT_CLASS = `shrink-0 text-slate-400 ${HIGHLIGHT_TEXT_CLASS}`
// 星球标注：文字的 span 截断。文字颜色设在节点上，引线（bg-current）与文字一起继承、高亮时一起换成主色。
// 边框平时透明、高亮时才显色：那 1 像素一直占着，高亮前后节点的尺寸不变
const PLANET_CLASS = `${BASE_CLASS} justify-center rounded border border-transparent bg-[#0a0f1c]/55 px-1 text-slate-200 ${HIGHLIGHT_BORDER_CLASS} data-[highlight=true]:text-[color:var(--primary-400)]`
// 引线：节点上方 1 像素宽的竖线，画在星球与标注之间的空隙里
const PLANET_LEADER_CLASS =
  'pointer-events-none absolute bottom-full left-1/2 h-[6px] w-px -translate-x-1/2 bg-current opacity-50'
const PLANET_TEXT_CLASS = 'min-w-0 truncate'
// forced 的节点压在其余标注之上
const FORCED_CLASS = 'z-[2]'
// 浅色文字加深色投影，压在亮的东西上也读得出来
const TEXT_SHADOW = '0 1px 2px rgba(0, 0, 0, 0.9), 0 0 6px rgba(0, 0, 0, 0.6)'

export class LabelLayer {
  /** 悬停：指针移到某个标注上时给它的 key，离开标注时给 null */
  onHover: ((key: string | null) => void) | null = null
  /** 按下：在某个标注上按下时给事件与它的 key */
  onPointerDown: ((event: PointerEvent, key: string) => void) | null = null

  private readonly container: HTMLElement
  private readonly nodes = new Map<string, LabelNode>()
  // 节点上的监听都挂在这一个信号上，释放时一次摘光
  private readonly listenerController = new AbortController()
  // 每帧的避让候选：数组每帧清空复用，候选对象逐个复用，只在数量变多时新分配
  private readonly candidates: LabelCandidate[] = []
  private readonly candidatePool: LabelCandidate[] = []
  private disposed = false

  constructor(container: HTMLElement) {
    this.container = container
    // 容器不接事件，只有标注节点接：画布的指针事件不会被这层透明的东西挡住
    container.style.pointerEvents = 'none'
  }

  /** 换上新的标注清单：key 还在的节点留着（文字、星球数、主色变了才改写），多的删、少的建；之后重新量一遍尺寸 */
  sync(items: LabelItem[]): void {
    const kept = new Set<string>()
    for (const item of items) {
      kept.add(item.key)
      const node = this.nodes.get(item.key)
      if (node) {
        this.rewrite(node, item)
      } else {
        this.nodes.set(item.key, this.createNode(item))
      }
    }
    for (const [key, node] of this.nodes) {
      if (kept.has(key)) continue
      node.el.remove()
      this.nodes.delete(key)
    }
    this.measureAll()

    // 字体还在加载时，加载完成之后文字的宽度会变：那时再量一次（图层已经释放就跳过）。
    // 字体早就加载完了尺寸就不会再变，不必挂回调
    if (document.fonts.status === 'loading') {
      document.fonts.ready.then(() => {
        if (!this.disposed) this.measureAll()
      })
    }
  }

  /**
   * 每帧调用：按帧摆节点、做避让、推进淡入淡出。
   * 显示着的（避让通过的）目标不透明度取 baseOpacity；让位的和这一帧没有帧的，目标为 0。
   * 每帧只写 transform、opacity、visibility，不读布局；高亮与置顶变了才写属性。
   */
  update(frames: LabelFrame[], obstacles: LabelObstacle[], viewport: { width: number; height: number }, dt: number): void {
    // 先把这一帧的状态清空：没有帧的节点，目标不透明度就是 0（留在上一帧的值上就不会淡出了）
    for (const node of this.nodes.values()) {
      node.frame = null
      node.target = 0
    }

    // 帧换算成避让候选：锚点是顶边中点，placeLabels 要的是矩形中心
    const candidates = this.candidates
    candidates.length = 0
    for (const frame of frames) {
      const node = this.nodes.get(frame.key)
      // 图层里还没有这个 key（调用方还没 sync）：没有节点可摆
      if (!node) continue
      node.frame = frame
      node.baseOpacity = frame.baseOpacity
      const candidate = this.candidateAt(candidates.length)
      candidate.key = frame.key
      candidate.x = frame.x
      candidate.y = frame.y + node.height / 2
      candidate.width = node.width
      candidate.height = node.height
      candidate.ownerClusterId = frame.ownerClusterId
      candidate.priority = frame.priority
      candidate.baseOpacity = frame.baseOpacity
      candidate.forced = frame.forced
      candidate.highlight = frame.highlight
      candidates.push(candidate)
    }

    for (const { key, visible } of placeLabels(candidates, obstacles, viewport)) {
      // 输出里只有刚传进去的 key，而传进去的都有节点
      const node = this.nodes.get(key)
      if (node) node.target = visible ? node.baseOpacity : 0
    }

    // 线性逼近目标：这一帧最多走 fadeRate × dt
    const step = LABELS.fadeRate * dt
    for (const node of this.nodes.values()) {
      const delta = node.target - node.opacity
      node.opacity = Math.abs(delta) <= step ? node.target : node.opacity + Math.sign(delta) * step
      this.draw(node)
    }
  }

  /** 释放：摘掉监听、移除全部节点；之后这个实例不再使用 */
  dispose(): void {
    this.listenerController.abort()
    for (const node of this.nodes.values()) node.el.remove()
    this.nodes.clear()
    this.onHover = null
    this.onPointerDown = null
    this.disposed = true
  }

  // ============ 内部 ============
  private createNode(item: LabelItem): LabelNode {
    const el = document.createElement('div')
    el.setAttribute('data-label', item.key)
    el.dataset.highlight = 'false'
    el.className = item.kind === 'cluster' ? CLUSTER_CLASS : PLANET_CLASS
    const style = el.style
    style.boxSizing = 'border-box'
    style.maxWidth = `${LABELS.maxWidthPx}px`
    style.fontSize = `${item.kind === 'cluster' ? LABELS.clusterFontPx : LABELS.planetFontPx}px`
    style.letterSpacing = LABELS.letterSpacing
    style.textShadow = TEXT_SHADOW
    // 还没有帧：先藏起来，第一次 update 给出不透明度之后再显示。
    // will-change 不在这里设：它让节点各占一个合成层，只在节点可见期间才加（见 draw）
    style.visibility = 'hidden'

    let name: HTMLElement
    let count: HTMLElement | null = null
    let dot: HTMLElement | null = null
    if (item.kind === 'cluster') {
      dot = document.createElement('span')
      dot.className = CLUSTER_DOT_CLASS
      name = document.createElement('span')
      name.className = CLUSTER_NAME_CLASS
      count = document.createElement('span')
      count.className = CLUSTER_COUNT_CLASS
      el.append(dot, name, count)
    } else {
      const leader = document.createElement('i')
      leader.className = PLANET_LEADER_CLASS
      name = document.createElement('span')
      name.className = PLANET_TEXT_CLASS
      el.append(leader, name)
    }

    // pointerenter / pointerleave 不冒泡，只能一个节点一个节点地挂
    const { signal } = this.listenerController
    el.addEventListener('pointerenter', () => this.onHover?.(item.key), { signal })
    el.addEventListener('pointerleave', () => this.onHover?.(null), { signal })
    el.addEventListener('pointerdown', event => this.onPointerDown?.(event, item.key), { signal })
    // 只拦掉浏览器自己的菜单：星图的右键菜单由按下处理在松开时弹
    el.addEventListener('contextmenu', event => event.preventDefault(), { signal })

    this.container.append(el)

    const node: LabelNode = {
      el,
      name,
      count,
      dot,
      text: '',
      detail: '',
      accent: '',
      width: 0,
      height: 0,
      opacity: 0,
      target: 0,
      frame: null,
      baseOpacity: 0,
      drawnX: NaN,
      drawnY: NaN,
      drawnOpacity: NaN,
      highlight: false,
      forced: false,
      visible: false
    }
    this.rewrite(node, item)
    return node
  }

  /** 把标注的文字、星球数、圆点颜色写进节点；与已经写进去的一样就不动 DOM */
  private rewrite(node: LabelNode, item: LabelItem): void {
    if (node.text !== item.text) {
      node.text = item.text
      node.name.textContent = item.text
    }
    const detail = item.detail ?? ''
    if (node.count && node.detail !== detail) {
      node.detail = detail
      node.count.textContent = detail
    }
    const accent = item.accent ?? ''
    if (node.dot && node.accent !== accent) {
      node.accent = accent
      node.dot.style.backgroundColor = accent
    }
  }

  /** 量一遍所有节点的尺寸并缓存：offsetWidth 要有布局才读得出，之后每帧只用缓存 */
  private measureAll(): void {
    for (const node of this.nodes.values()) {
      node.width = node.el.offsetWidth
      node.height = node.el.offsetHeight
    }
  }

  /** 第 index 个候选的缓冲对象（不够时补一个） */
  private candidateAt(index: number): LabelCandidate {
    let candidate = this.candidatePool[index]
    if (!candidate) {
      candidate = { key: '', x: 0, y: 0, width: 0, height: 0, priority: 0, baseOpacity: 0, forced: false, highlight: false }
      this.candidatePool[index] = candidate
    }
    return candidate
  }

  /** 把一个节点这一帧的状态写进 DOM */
  private draw(node: LabelNode): void {
    const { el } = node
    // 完全透明、这一帧也没有要淡入的意思（否则上面已经推进一步了）：藏起来就好，位置留到再显示时写
    if (node.opacity === 0) {
      if (node.visible) {
        node.visible = false
        el.style.visibility = 'hidden'
        // 藏起来的节点不必占着合成层
        el.style.willChange = ''
      }
      return
    }

    const frame = node.frame
    if (frame) {
      if (node.drawnX !== frame.x || node.drawnY !== frame.y) {
        node.drawnX = frame.x
        node.drawnY = frame.y
        el.style.transform = `translate3d(${frame.x}px, ${frame.y}px, 0) translateX(-50%)`
      }
      if (node.highlight !== frame.highlight) {
        node.highlight = frame.highlight
        el.dataset.highlight = String(frame.highlight)
      }
      if (node.forced !== frame.forced) {
        node.forced = frame.forced
        el.classList.toggle(FORCED_CLASS, frame.forced)
      }
    }

    // 位置、高亮都写好了再显示，免得先在旧位置上闪一下；will-change 只在可见期间加上
    if (!node.visible) {
      node.visible = true
      el.style.willChange = 'transform, opacity'
      el.style.visibility = ''
    }
    if (node.drawnOpacity !== node.opacity) {
      node.drawnOpacity = node.opacity
      el.style.opacity = String(node.opacity)
    }
  }
}
