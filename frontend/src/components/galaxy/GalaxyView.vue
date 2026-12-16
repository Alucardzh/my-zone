<template>
  <div ref="rootRef" class="relative h-full w-full overflow-hidden select-none">
    <canvas ref="canvasRef" class="block h-full w-full cursor-grab touch-none outline-none"></canvas>

    <!-- DOM 标注图层：星团与星球的名字。节点由 StarScene 的标注图层创建和摆放，这里只提供容器。
         手势进行中带 data-gesture="active"：标注不接指针事件，光标与悬停都交给画布 -->
    <div
      ref="labelHostRef"
      class="group pointer-events-none absolute inset-0 z-10"
      :data-gesture="gestureActive ? 'active' : undefined"
    ></div>

    <!-- 聚焦标牌：聚焦着的星团的名称、星球数与各状态的数量。
         编辑模式下提示条是居中的，标牌下移到 top-36（144 像素）给它让位：提示条在窄屏下会折成三行，底边约 140 像素 -->
    <div
      v-if="focusPlaque"
      ref="plaqueRef"
      class="pointer-events-none absolute left-5 z-10 max-w-xs rounded-2xl border border-white/10 bg-[#0a0f1c]/70 px-4 py-3 backdrop-blur-md"
      :class="uiStore.isEditMode ? 'top-36' : 'top-20'"
    >
      <div class="flex items-center gap-2">
        <span class="size-2.5 shrink-0 rounded-full" :style="{ backgroundColor: focusPlaque.accent }"></span>
        <span class="min-w-0 truncate text-sm font-semibold text-white">{{ focusPlaque.name }}</span>
      </div>
      <p class="mt-1 text-xs text-slate-400">{{ focusPlaque.planetCount }} 颗星球</p>
      <div
        v-if="focusPlaque.statusCounts.length > 0"
        class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300"
      >
        <span v-for="entry in focusPlaque.statusCounts" :key="entry.status" class="flex items-center gap-1.5">
          <span :class="['size-2 rounded-full', STATUS_DOT[entry.status]]"></span>
          <span>{{ STATUS_TEXT[entry.status] }}</span>
          <span class="tabular-nums text-slate-400">{{ entry.count }}</span>
        </span>
      </div>
    </div>

    <!-- 星球悬浮提示 -->
    <div
      v-if="tooltip.visible"
      class="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y - 14}px` }"
    >
      <div class="rounded-xl border border-white/10 bg-[#0a0f1c]/90 px-3 py-2 text-xs shadow-2xl backdrop-blur-md">
        <div class="flex items-center gap-2">
          <span :class="['size-2 rounded-full', tooltip.dotClass]"></span>
          <span class="font-semibold text-white">{{ tooltip.name }}</span>
        </div>
        <p class="mt-1 text-slate-400">{{ tooltip.status }}</p>
      </div>
    </div>

    <!-- 右键菜单 -->
    <ContextMenu
      :visible="menu.visible"
      :position="menu.position"
      :items="menu.items"
      @close="menu.visible = false"
    />

    <!-- 空状态：提示正好压在主星上，垫一层半透明深色底，浅色文字才读得出来 -->
    <div
      v-if="!hasClusters"
      class="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <div
        class="mx-4 flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl border border-white/10 bg-[#0a0f1c]/70 px-8 py-6 text-center backdrop-blur-md"
      >
        <span class="material-symbols-outlined text-5xl text-slate-600">hub</span>
        <p class="text-base font-medium text-slate-300">还没有星团</p>
        <p class="text-sm text-slate-500">
          展开左上角菜单，点击「添加分类」创建第一个星团
        </p>
      </div>
    </div>

    <!-- 编辑模式提示 -->
    <div
      v-if="uiStore.isEditMode"
      ref="editHintRef"
      class="pointer-events-none absolute left-1/2 top-20 z-10 -translate-x-1/2 rounded-full border border-primary-400/40 bg-primary-900/40 px-4 py-1.5 text-xs text-primary-200 backdrop-blur-md"
    >
      编辑模式：点击星球编辑 · 拖拽星球可移动到其他星团 · 右键打开菜单
    </div>

    <!-- 回到全景 -->
    <button
      v-if="uiStore.focusedCategoryId !== null"
      ref="overviewButtonRef"
      class="absolute bottom-5 left-5 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-[#0a0f1c]/80 px-4 py-2 text-sm text-slate-200 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white"
      @click="uiStore.focusCategory(null)"
    >
      <span class="material-symbols-outlined text-lg">zoom_out_map</span>
      <span>回到全景</span>
    </button>

    <!-- HUD 遥测（阶段 5，§5.9-9）：星团数、星球数、本次会话的跃迁次数。只在内存计数。
      每 0.5 秒节流更新（不逐帧 set），放在图例上方 -->
    <div
      class="pointer-events-none absolute bottom-14 right-5 z-10 hidden rounded-full border border-white/10 bg-[#0a0f1c]/70 px-4 py-1.5 text-[11px] tracking-wide text-slate-400 backdrop-blur-md sm:flex"
    >
      <span>{{ telemetry }}</span>
    </div>

    <!-- 图例 -->
    <div
      ref="legendRef"
      class="pointer-events-none absolute bottom-5 right-5 z-10 hidden items-center gap-4 rounded-full border border-white/10 bg-[#0a0f1c]/70 px-4 py-2 text-xs text-slate-300 backdrop-blur-md sm:flex"
    >
      <span class="flex items-center gap-1.5">
        <span class="size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"></span>可连接
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2 rounded-full bg-emerald-400 ring-2 ring-sky-400"></span>备用可连接
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2 rounded-full bg-slate-500"></span>不可连接
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2 animate-pulse rounded-full bg-amber-400"></span>检测中
      </span>
    </div>
      <!-- 亮度设置面板（齿轮打开）：Teleport 到 body，独立于画布 -->
  <BrightnessPanel />
</div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useWebsitesStore } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import { ConnectionStatus, type Category, type Website } from '@/types'
import ContextMenu, { type ContextMenuItem } from '@/components/common/ContextMenu.vue'
import { accentForCategory } from './accents'
import BrightnessPanel from './BrightnessPanel.vue'
import { parseHeatAt } from './core/heat'
import { resolveMigrations, type MigrationCategory, type ResolvedMigration } from './core/migrationPipeline'
import { shouldEnterCruise, type CruiseBlockers } from './core/cruise'
import { type PlanetRankInput } from './core/clusterOrbits'
import { mergeMigrations } from './core/ranking'
import { matchTargets, type SearchTarget } from './core/search'
import { STATUS_DOT } from './core/statusColors'
import { parseLabelKey, type RectObstacle } from './core/labelLayout'
import { pickAt, pickDropTarget, resolveClick, type Pick, type PressedTarget } from './core/picking'
import { CameraRig, sameView, type CameraState } from './core/cameraRig'
import {
  CAMERA,
  FORM,
  MIGRATION,
  PICKING,
  SEARCH,
  TELEMETRY
} from './settings'
import { StarScene, type SceneData, type ScenePoints, type SceneWebsite } from './scene/StarScene'
import { applyCameraState } from './scene/cameraAdapter'

const emit = defineEmits<{
  editWebsite: [website: Website]
  addWebsite: [categoryId: number]
  editCategory: [category: Category]
}>()

const websitesStore = useWebsitesStore()
const uiStore = useUIStore()
const toastStore = useToastStore()

const rootRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
// DOM 标注图层的容器：挂载时交给场景（scene.attachLabels）
const labelHostRef = ref<HTMLDivElement | null>(null)
// 盖在标注上面的四块 HUD 面板：它们是标注的障碍，量出来交给场景（见 measureLabelBlocks）
const plaqueRef = ref<HTMLDivElement | null>(null)
const editHintRef = ref<HTMLDivElement | null>(null)
const overviewButtonRef = ref<HTMLButtonElement | null>(null)
const legendRef = ref<HTMLDivElement | null>(null)
const hasClusters = computed(() => websitesStore.visibleCategories.length > 0)

const tooltip = ref({ visible: false, x: 0, y: 0, name: '', status: '', dotClass: '' })
const menu = ref<{ visible: boolean; position: { x: number; y: number }; items: ContextMenuItem[] }>({
  visible: false,
  position: { x: 0, y: 0 },
  items: []
})

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  [ConnectionStatus.UNTESTED]: '未检测',
  [ConnectionStatus.CHECKING]: '检测中…',
  [ConnectionStatus.AVAILABLE]: '可连接',
  [ConnectionStatus.BACKUP_AVAILABLE]: '备用链接可连接',
  [ConnectionStatus.UNAVAILABLE]: '不可连接'
}

// 状态圆点的色表取自 core/statusColors.ts 的共用常量（与 Header 的结果列表同源，Task 5 审查 Minor ①）

// ============ 场景数据 ============
// 场景自己不读 store：这里把 store 里的分类与网站组装成 SceneData。没有对应分类的网站不进场景。
const buildSceneData = (): SceneData => {
  const categories = websitesStore.categories
  const categoryIds = new Set(categories.map(category => category.id))

  const websites: SceneWebsite[] = []
  for (const site of websitesStore.websites) {
    const categoryId = site.category_id
    if (categoryId === undefined || !categoryIds.has(categoryId)) continue
    websites.push({
      id: site.id,
      categoryId,
      name: site.name,
      icon: site.icon,
      sortOrder: site.sort_order ?? 0,
      heat: site.heat ?? 0,
      heatAt: parseHeatAt(site.heat_at),
      status: site.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED
    })
  }

  return {
    categories: categories.map(category => ({
      id: category.id,
      name: category.name,
      sortOrder: category.sort_order ?? 0,
      visible: !websitesStore.isCategoryHidden(category.id)
    })),
    websites,
    now: Date.now()
  }
}

// ============ 搜索筛选（设计 §5.8「输入时」） ============
// 筛选状态的唯一数据源：查询词变化（去抖后）用 matchTargets 重算一次，keep 集缓存在这里；
// rebuild 沿用缓存（结构变化不重跑匹配），幽灵集每次应用时按当前显隐重算——恢复显示这类
// 不改变匹配结果的状态变化也要立刻得到正确的幽灵集。matchTargets 不在每帧 / 每次重建跑。
let searchFilter: { planets: Set<number>; clusters: Set<number> } | null = null

/** 把 store 的分类与网站转成搜索目标：隐藏星团的星球照常进列表（hiddenCluster 标记，设计 §5.8） */
const buildSearchTargets = (): { planets: SearchTarget[]; clusters: SearchTarget[] } => {
  const planets: SearchTarget[] = []
  const clusters: SearchTarget[] = []
  for (const category of websitesStore.categories) {
    clusters.push({
      kind: 'cluster',
      id: category.id,
      name: category.name,
      planetCount: 0,
      heat: 0,
      hiddenCluster: websitesStore.isCategoryHidden(category.id)
    })
  }
  for (const site of websitesStore.websites) {
    const categoryId = site.category_id
    if (categoryId === undefined) continue
    const category = websitesStore.categories.find(item => item.id === categoryId)
    if (!category) continue
    const cluster = clusters.find(item => item.id === categoryId)
    if (cluster && cluster.kind === 'cluster') cluster.planetCount += 1
    planets.push({
      kind: 'planet',
      id: site.id,
      name: site.name,
      url: site.url,
      clusterId: categoryId,
      clusterName: category.name,
      heat: site.heat ?? 0,
      heatAt: parseHeatAt(site.heat_at),
      hiddenCluster: websitesStore.isCategoryHidden(categoryId)
    })
  }
  return { planets, clusters }
}

/** 按当前查询词重算 keep 集：命中星球 id（planets）与命中星团 id + 命中星球所在星团 id（clusters） */
const recomputeSearchFilter = () => {
  const query = websitesStore.searchQuery.trim().toLowerCase()
  if (!query) {
    searchFilter = null
    return
  }
  const { planets, clusters } = buildSearchTargets()
  const rows = matchTargets(query, planets, clusters, Date.now())
  const planetIds = new Set<number>()
  const clusterIds = new Set<number>()
  for (const row of rows) {
    if (row.target.kind === 'planet') {
      planetIds.add(row.target.id)
      clusterIds.add(row.target.clusterId)
    } else {
      clusterIds.add(row.target.id)
    }
  }
  searchFilter = { planets: planetIds, clusters: clusterIds }
}

// 幽灵集的复用容器：applySearchFilter 每次重算内容（重建 / 去抖后才会调，不在每帧路径里）
const ghostClusterIds = new Set<number>()

/** 把筛选集应用到场景：星球淡化 + 幽灵星团 + 搜索高亮三样同源。空查询 → 原样（恢复幽灵与标注） */
const applySearchFilter = () => {
  if (!scene) return
  if (searchFilter === null) {
    scene.setDimmed(null)
    scene.setSearchHighlight(null)
    return
  }
  // 幽灵集 = 显示着的星团 − keep 星团：隐藏的星团不占画面，不进幽灵集
  ghostClusterIds.clear()
  for (const category of websitesStore.categories) {
    if (websitesStore.isCategoryHidden(category.id)) continue
    if (!searchFilter.clusters.has(category.id)) ghostClusterIds.add(category.id)
  }
  scene.setDimmed(searchFilter.planets, ghostClusterIds)
  scene.setSearchHighlight(searchFilter.planets)
}

const findWebsite = (id: number): Website | undefined =>
  websitesStore.websites.find(site => site.id === id)

const findCategory = (id: number): Category | undefined =>
  websitesStore.categories.find(category => category.id === id)

// ============ 场景与镜头 ============
// 场景与镜头状态机在挂载时创建
let scene: StarScene | null = null
let rig: CameraRig | null = null
let rafId = 0
let lastTime = 0
let resizeObserver: ResizeObserver | null = null

// 场景是否已经建出来（挂载之后）。聚焦标牌的 computed 靠它知道可以重新向场景取数了：
// 组件重新挂载时聚焦状态可能还在，而 statusKey / structureKey / focusedCategoryId 都没变，光靠它们不会重算
const sceneReady = ref(false)

// 当前悬停的目标：星球、星团，或 null（什么都没悬停）；提示只在悬停星球时出现
let hover: Pick = null

// 第一根指针按下时点中的目标：没越过阈值就松开时，点击与右键菜单都按它判定。
// 手势结束（endGesture）时清掉，之后的松开不会再拿它当点击
let pressed: PressedTarget | null = null

// 一次手势：从第一根指针按下到它松开。按下时定下候选动作（orbit 环绕 / pan 平移 / planet 拖星球），
// 位移越过阈值才真正开始拖动；第二根指针落下时改成 pinch（双指缩放 + 平移）
type DragAction = 'orbit' | 'pan' | 'planet' | 'pinch'
const drag = {
  pointerId: -1, // 这次手势的指针（双指手势里先落下的那一根）
  button: 0, // 按下时的按键
  startX: 0, // 按下的位置
  startY: 0,
  lastX: 0, // 上一次 pointermove 的位置
  lastY: 0,
  threshold: 0, // 拖动阈值（像素）：鼠标 PICKING.dragThresholdPx、触屏 PICKING.touchDragThresholdPx
  passed: false, // 是否已经越过阈值
  action: null as DragAction | null, // 候选或正在进行的行为；null = 没有手势，或拖动已被作废
  planetId: null as number | null, // 编辑模式下按住的星球：越过阈值后拖它
  homeClusterId: null as number | null, // 按住的星球所在的星团：按下时从同一份屏幕点里记下，拖动时它不能当落点
  grabX: 0, // 按下时指针相对被按目标的偏移（画布像素）：拖星球时从指针位置里减掉，星球不跳到指针下
  grabY: 0,
  pinchIds: [] as number[], // 双指手势里的两根指针
  pinchDistance: 0, // 上一次移动时的两指距离（像素）
  pinchX: 0, // 上一次移动时的两指中点
  pinchY: 0
}
// 按下着的指针：pointerId → 最近一次位置。拖动只认表里的指针
const activePointers = new Map<number, { x: number; y: number }>()
// 手势进行中（按下时置 true，手势结束或指针被全部取消时清）：标注宿主带着 data-gesture="active"，标注就不接指针事件
const gestureActive = ref(false)
// 多指手势抬了一根、但还有手指按着：在它们全部抬起之前不再接受新的手势（不要在只剩一根手指时突然变成环绕）
let gestureOver = false
let dropClusterId: number | null = null

// 重建场景后的镜头规则（保留用户的镜头意图）：
// 1. 重建之前停在全景上 → 飞到新的全景（空星图里新建第一个分类时，镜头才不会贴在它上面）。
//    「停在全景上」指镜头的目标值与默认全景视角逐项相等（CameraRig.isAtOverview）：
//    滚轮缩放或平移过的全景不算，那已经是用户挪过的镜头；
// 2. 聚焦中的星团还在，且它的规范聚焦状态（scene.focusView 给出的那个）因这次重建变了 → 飞到新的规范聚焦状态；
//    没变就不动镜头——用户环绕、缩放过之后再改个名字，镜头不会飞回默认的聚焦视角；
// 3. 聚焦中的星团没了 → 清掉聚焦状态，镜头飞回全景（见下面）；
// 4. 其余情况镜头保持不动，只靠每帧的 setBounds 把目标距离收进新的范围。
// 首次构建时镜头状态机按当时的星图范围创建，镜头直接就位。
const rebuild = () => {
  if (!scene) return

  // 读「重建之前的镜头状态」之前，先把镜头状态机的范围同步到场景此刻的范围。
  // 状态机的范围是 animate 每帧 setBounds 一次的，而一帧之内可能连续重建两次
  // （冷加载时分类、网站两个响应先后只差几毫秒，各触发一次，中间不出动画帧）：
  // 第二次重建开始时，状态机手里的范围还停在上一次重建之前，镜头却已被上一次重建飞向了新的全景距离。
  // 拿它去和手里的旧范围比，isAtOverview() 成了 false，下面的规则 1 不触发，镜头就停在
  // 「只有分类、还没有网站」时的全景距离上；之后每帧的 setBounds 看到的也一直是 false，
  // 「停在全景上」从此丢失。setBounds 对停在全景上的镜头会把目标距离一并对齐，
  // 同步之后 wasOverview 就是对着场景此刻的范围判断的。首次构建时状态机还不存在，这一步跳过。
  // 聚焦那一条（规则 2）不受影响：它比的是重建前后各由场景算出来的规范聚焦状态，不经过状态机的范围
  rig?.setBounds(scene.bounds())

  // 两样都要拿重建之前的状态来比，所以在重建场景之前先记下来
  const wasOverview = rig?.isAtOverview() ?? false
  // 聚焦星团重建前的规范聚焦状态；没聚焦、或聚焦的星团不在场景里时，它就是全景状态
  const focusBefore = scene.focusView(uiStore.focusedCategoryId)

  scene.setData(buildSceneData())
  // 重建把筛选状态清了（setData 的口径），这里按缓存重设——不重跑匹配
  applySearchFilter()
  // 重建也把锁定对清了（同一个口径）：按 store 里仍然持有的锁定重设场景侧。
  // watch(uiStore.lockedPlanet) 只在 store 引用变化时触发，重建不在其中——不补这一步的话，
  // 锁定途中改个名字/拖放排序/切换显隐，公转冻结与瞄准框每帧跟随就静默停了，
  // 瞄准框 DOM 冻结在最后位置（hide 只在解锁监听里调）。恢复显示那条路径随后 store 监听幂等重设，无副作用
  const locked = uiStore.lockedPlanet
  scene.setLockedPlanet(locked?.planetId ?? null, locked?.clusterId ?? null)

  // 旧对象连同它们的悬停、拖拽状态一起作废
  clearHover()
  // 拖星球途中重建：这次拖拽作废（松开时不提交，也不当作点击）
  drag.planetId = null
  if (drag.action === 'planet') drag.action = null
  dropClusterId = null
  scene.endDrag()
  // 这里不动镜头的拖动与余势：滑行途中重建时镜头照常滑完。会打断余势的只有下面的 flyTo / jumpTo

  const view = scene.focusView(uiStore.focusedCategoryId)
  if (!rig) {
    rig = new CameraRig(scene.bounds())
    scene.rig = rig
    rig.setLens((scene.camera.fov * Math.PI) / 180, scene.camera.aspect)
    rig.jumpTo(view.state)
  } else if (view.clusterId !== null) {
    // 聚焦的星团还在：它的规范聚焦状态因这次重建变了（星团半径变了、它在星图里的位置挪了之类）才飞过去；
    // 没变就不动镜头
    if (!sameView(focusBefore.state, view.state)) rig.flyTo(view.state)
  } else if (wasOverview) {
    // 之前停在全景上：飞到新的全景（此时 view.state 就是新的全景——没聚焦，或聚焦的星团已经不在）
    rig.flyTo(view.state)
  }
  // 其余情况不在这里动镜头：目标距离由每帧的 setBounds 收进新的范围
  //
  // 聚焦中的星团已经不在了：清掉聚焦状态，「回到全景」按钮随之消失。
  // 这次清空会触发 focusedCategoryId 的监听，镜头顺路飞回全景（原本聚焦的对象没了，没有可保留的意图）
  if (view.clusterId === null && uiStore.focusedCategoryId !== null) uiStore.focusCategory(null)

  // 标注图层换上新的清单；聚焦状态也告诉场景——聚焦中不排星团标注（星团名由标牌显示）
  scene.setFocus(uiStore.focusedCategoryId)
  scene.labels?.sync(scene.labelItems())

  // 排名快照刷新（阶段 3）：重建即「按当前排名重新排好」，迁移快照要跟上——
  // 重建后的第一次热度变化拿这份快照当 before
  lastRankingInput = buildRankingInput()

  // 摊平目标重设（阶段 4）：重建把每个星团的 currentFlatness 归 0（节点字面量），
  // 此刻的形态目标是平面的话，不重设就停在了立体——按 flatnessTarget 补一次（目标没变时 no-op）
  scene.setFlatnessTarget(flatnessTarget)

  // 排队中的迁移作废（阶段 3 修复）：pendingMigration 的目标位置是按「删除 / 增删之前的
  // 布局」算的，重建已经按新布局排好了节点——把旧批次套到新节点上会把星团拖到旧布局的
  // 位置（实测：删除 Tailscale 星团后点 DEV 定位飞错位置）。快照已在上面刷新，新的迁移
  // 由下一次热度变化重新计算
  pendingMigration = null
  window.clearTimeout(migrationIdleTimer)
}

// ============ 动画循环 ============
const animate = (now: number) => {
  rafId = requestAnimationFrame(animate)
  if (!scene || !rig) return

  const dt = Math.min((now - lastTime) / 1000, 0.1)
  lastTime = now

  // 形态判定与闲置巡航（阶段 4）：先推进状态机（可能改目标方位角），再推进镜头
  updateFlatnessTarget()
  updateCruise()
  // 跃迁计数（阶段 5）：飞行的上升沿（一次飞行动画计 1 次）
  const flyingNow = rig.isFlying()
  if (flyingNow && !wasFlying.value) jumpCount.value++
  wasFlying.value = flyingNow
  // 镜头：范围 → 视场 → 推进一帧 → 写进相机
  rig.setBounds(scene.bounds())
  rig.setLens((scene.camera.fov * Math.PI) / 180, scene.camera.aspect)
  // 快速定位的锁定跟随：锁定存在时每帧把目标点改成「星团中心向锁定星球偏移 60%」后的世界坐标，
  // 在 rig.update 之前调（这一帧的目标值先落定，镜头再朝它平滑/飞行）。retarget 只改目标点，
  // 不碰方位角、极角与距离，也不取消飞行——星球公转时镜头目标点每帧跟着它走，聚焦距离不变。
  // 锁定对悬空（星球刚被删掉、重建还没重设）时返回 null：这一帧不改目标点，镜头停在原地
  const lockedTarget = scene.lockedPlanetTarget()
  if (lockedTarget !== null) rig.retarget(lockedTarget.x, lockedTarget.y, lockedTarget.z)
  rig.update(dt)
  applyCameraState(scene.camera, rig.current())

  scene.update(dt, hover)

  // 悬浮提示跟随
  followTooltip()
}

// ============ 悬停与提示 ============
const samePick = (a: Pick, b: Pick): boolean => a?.kind === b?.kind && a?.id === b?.id

const setCursor = (value: string) => {
  if (canvasRef.value) canvasRef.value.style.cursor = value
}

// 提示要用的信息：名称取 store 里的实时值，状态取场景里的
const tooltipInfo = (id: number) => {
  const info = scene?.planetScreen(id)
  if (!info) return null
  return { ...info, name: findWebsite(id)?.name ?? info.name }
}

// 星球 → 弹提示、光标 pointer；星团 → 不弹提示、光标 pointer；什么都没悬停 → 收起提示、光标 grab
const setHover = (next: Pick) => {
  if (samePick(hover, next)) return

  const info = next?.kind === 'planet' ? tooltipInfo(next.id) : null
  // 星团不弹提示，直接记下；星球取不到提示信息（刚被删掉、或刚转到镜头背后）时当作没悬停
  hover = next?.kind === 'cluster' ? next : info ? next : null
  if (info) {
    tooltip.value = {
      visible: true,
      x: tooltip.value.x,
      y: tooltip.value.y,
      name: info.name,
      status: STATUS_TEXT[info.status],
      dotClass: STATUS_DOT[info.status]
    }
  } else {
    tooltip.value.visible = false
  }
  setCursor(hover ? 'pointer' : 'grab')
}

// 强制清空悬停（场景重建后旧对象已经不在了）
const clearHover = () => {
  const hadHover = hover !== null
  hover = null
  tooltip.value.visible = false
  if (hadHover) setCursor('grab')
}

// 悬浮提示跟随星球；状态检测后名称/状态可能变化，悬浮提示需实时跟随
const followTooltip = () => {
  if (!scene || hover?.kind !== 'planet') return

  const info = tooltipInfo(hover.id)
  if (!info) {
    clearHover()
    return
  }
  tooltip.value.x = info.x
  tooltip.value.y = info.y
  const statusText = STATUS_TEXT[info.status]
  if (tooltip.value.name !== info.name || tooltip.value.status !== statusText) {
    tooltip.value.name = info.name
    tooltip.value.status = statusText
    tooltip.value.dotClass = STATUS_DOT[info.status]
  }
}

// ============ 交互 ============
// 指针位置换算成 NDC（−1…1）；拿不到画布矩形时返回 null
const updatePointer = (point: { clientX: number; clientY: number }): { x: number; y: number } | null => {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return null
  return {
    x: ((point.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((point.clientY - rect.top) / rect.height) * 2 + 1
  }
}

// 指针位置换算成相对画布左上角的 CSS 像素（拾取用的坐标系，与 screenPoints() 一致）；拿不到画布矩形时返回 null
const canvasPoint = (point: { clientX: number; clientY: number }): { x: number; y: number } | null => {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return null
  return { x: point.clientX - rect.left, y: point.clientY - rect.top }
}

// 量出盖在标注上面的 HUD 面板，交给场景当标注的障碍——面板让指针事件穿过去，被盖住的标注看不见却还能悬停和点击。
// 只量此刻显示着的（v-if 没渲染、或者被 CSS 藏起来的，offsetParent 为空；再滤掉量不出宽高的），
// 坐标换算成画布坐标；矩形对象反复改写，不每次新分配。
// 只在面板可能变了的时候调（聚焦 / 编辑模式 / 状态 / 结构变化之后、尺寸变化之后），每帧不读布局
const labelBlockPool: RectObstacle[] = []
const labelBlocks: RectObstacle[] = []
const measureLabelBlocks = () => {
  const canvasRect = canvasRef.value?.getBoundingClientRect()
  if (!canvasRect || !scene) return

  const panels = [plaqueRef.value, editHintRef.value, overviewButtonRef.value, legendRef.value]
  let count = 0
  for (const panel of panels) {
    if (!panel || panel.offsetParent === null) continue
    const rect = panel.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    const block = labelBlockPool[count] ?? (labelBlockPool[count] = { left: 0, top: 0, right: 0, bottom: 0 })
    block.left = rect.left - canvasRect.left
    block.top = rect.top - canvasRect.top
    block.right = rect.right - canvasRect.left
    block.bottom = rect.bottom - canvasRect.top
    labelBlocks[count] = block
    count++
  }
  labelBlocks.length = count
  scene.setLabelBlocks(labelBlocks)
}

// 目标在同一次 screenPoints() 里的屏幕位置：星球取它的位置，星团取核心的；
// 目标不在返回里（被隐藏、到了镜头背后）时为 null
const screenPositionOf = (pick: Pick, points: ScenePoints): { x: number; y: number } | null => {
  const list = pick?.kind === 'planet' ? points.planets : pick?.kind === 'cluster' ? points.clusters : []
  const found = list.find(item => item.id === pick?.id)
  return found ? { x: found.x, y: found.y } : null
}

// 指针位置（画布像素）在一份 screenPoints() 里点中了什么：悬停、按下、双击三处共用。
// 隐藏的、镜头背后的目标不在 points 里，自然点不中
const pickOnScreen = (at: { x: number; y: number }, points: ScenePoints): Pick =>
  pickAt(at.x, at.y, points.planets, points.clusters)

// 这次手势是否归这根指针：双指手势看它是不是那两根之一，其余看它是不是按下时那一根
const ownsGesture = (pointerId: number): boolean =>
  drag.action === 'pinch' ? drag.pinchIds.includes(pointerId) : pointerId === drag.pointerId

// 结束当前手势。还有指针按着（双指手势只抬了一根）时，等它们全部抬起才接受新的手势
const endGesture = () => {
  const wasDragging = drag.passed
  drag.action = null
  drag.passed = false
  drag.pointerId = -1
  drag.planetId = null
  drag.homeClusterId = null
  drag.grabX = 0
  drag.grabY = 0
  drag.pinchIds = []
  dropClusterId = null
  pressed = null
  gestureOver = activePointers.size > 0
  gestureActive.value = false
  if (wasDragging) setCursor('grab')
}

// 所有按键的按下处理；labelPick 非空表示这次按下发生在某个标注上，目标就是它（标注等同它的目标）
const onPointerDown = (event: PointerEvent, labelPick: Pick | null = null) => {
  markInput()
  // 只拦中键的默认行为：Linux 上 Chrome 的中键自动滚动会吞掉后面的移动事件。
  // 左键不拦——拦了的话点画布就不再让搜索框失焦
  if (event.button === 1) event.preventDefault()
  const at = canvasPoint(event)
  if (!at || !scene || !rig) return

  // 新的一次拖动：先停下松手后的余势，免得按住之后镜头还在滑
  rig.stopInertia()
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  // 捕获指针：拖到画布外也一直收得到移动与松开
  canvasRef.value?.setPointerCapture(event.pointerId)

  // 上一轮多指手势还没收尾：这根指针只记进表里，不开始新的手势
  if (gestureOver) return
  // 从这里起手势开始：标注不再接指针事件，光标与悬停都交给画布
  gestureActive.value = true

  if (activePointers.size === 1) {
    // 第一根指针：记下按键与起点，定下候选动作
    const touch = event.pointerType === 'touch'
    drag.pointerId = event.pointerId
    drag.button = event.button
    drag.startX = event.clientX
    drag.startY = event.clientY
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    drag.threshold = touch ? PICKING.touchDragThresholdPx : PICKING.dragThresholdPx
    drag.passed = false
    // 不管按的是哪个键都先拾取一次：没越过阈值就松开时，点击与右键菜单都按按下时点中的目标判定。
    // 按在标注上时目标就是标注指向的那个，不再按指针位置拾取；它的屏幕位置照常从同一份屏幕点里取
    const points = scene.screenPoints()
    const pick = labelPick ?? pickOnScreen(at, points)
    const object = screenPositionOf(pick, points)
    pressed = pick && object ? { pick, pointer: at, object } : null
    // 记下抓取偏移（指针 − 目标的屏幕位置）：拖星球时星球保持在这一刻相对指针的位置，不跳到指针下
    drag.grabX = object ? at.x - object.x : 0
    drag.grabY = object ? at.y - object.y : 0
    // 先看按键：右键、中键、Shift + 左键一律平移，即使按在星球上；
    // 其余——不带 Shift 的左键在编辑模式下按在星球上是拖星球，别的（左键、触屏）是环绕
    const pans = !touch && (event.button !== 0 || event.shiftKey)
    // 按住的星球连同它所在的星团从这同一份屏幕点里记下：拖动时不用再从屏幕点反查它的星团
    const dragged =
      !pans && pick?.kind === 'planet' && uiStore.isEditMode ? points.planets.find(planet => planet.id === pick.id) : undefined
    drag.planetId = dragged?.id ?? null
    drag.homeClusterId = dragged?.clusterId ?? null
    drag.action = pans ? 'pan' : drag.planetId !== null ? 'planet' : 'orbit'
    return
  }

  if (activePointers.size === 2) {
    // 第二根指针落下：改做双指手势
    startPinch()
  }
  // 第三根及以后：只记进活动指针表，不改变手势，也不参与双指手势（movePinch 只认 pinchIds 里的那两根）
}

// 第二根指针落下：改做双指手势，记下两指的距离与中点；之前的单指拖动（含拖星球）就此作废
const startPinch = () => {
  const [first, second] = [...activePointers.values()]
  drag.pinchIds = [...activePointers.keys()]
  drag.pinchDistance = Math.hypot(second.x - first.x, second.y - first.y)
  drag.pinchX = (first.x + second.x) / 2
  drag.pinchY = (first.y + second.y) / 2
  if (drag.action === 'planet') scene?.endDrag()
  drag.action = 'pinch'
  drag.passed = true
  drag.planetId = null
  dropClusterId = null
  // 单指拖动攒下的记账不带进双指手势：清掉，之后不会冒出单指的余势
  rig?.stopInertia()
  setHover(null)
  setCursor('grabbing')
}

// 双指手势：只由 pinchIds 里的那两根手指驱动。两指距离的变化是缩放（朝两指中点），中点的位移是平移。
// 两指并得太近（小于 pinchMinDistancePx）时不缩放——那时距离上一点抖动就是很大的比值；
// 上一次的距离也在 pinchMinDistancePx 以内时，张开的那一下同样不缩放（否则从几像素张开会被算成一次凭空的大幅放大）；
// 单次比值再钳到 pinchStepLimit 的倒数与它之间，一步跳变不会把镜头甩到最近或最远
const movePinch = (event: PointerEvent) => {
  if (!drag.pinchIds.includes(event.pointerId)) return
  const otherId = drag.pinchIds[0] === event.pointerId ? drag.pinchIds[1] : drag.pinchIds[0]
  const other = activePointers.get(otherId)
  if (!other) return

  const distance = Math.hypot(event.clientX - other.x, event.clientY - other.y)
  const midX = (event.clientX + other.x) / 2
  const midY = (event.clientY + other.y) / 2
  const previous = drag.pinchDistance
  if (distance !== previous && distance >= CAMERA.pinchMinDistancePx && previous >= CAMERA.pinchMinDistancePx) {
    const ratio = Math.min(CAMERA.pinchStepLimit, Math.max(1 / CAMERA.pinchStepLimit, previous / distance))
    const ndc = updatePointer({ clientX: midX, clientY: midY })
    if (ndc) rig?.zoom(ratio, ndc.x, ndc.y)
  }
  if (midX !== drag.pinchX || midY !== drag.pinchY) rig?.pan(midX - drag.pinchX, midY - drag.pinchY)
  drag.pinchDistance = distance
  drag.pinchX = midX
  drag.pinchY = midY
}

const onPointerMove = (event: PointerEvent) => {
  markInput()
  if (!scene || !rig) return
  const active = activePointers.get(event.pointerId)

  // 没有指针按着：只做悬停（别的指针按着时也不弹提示）
  if (!active) {
    if (activePointers.size === 0) {
      const at = canvasPoint(event)
      if (at) setHover(pickOnScreen(at, scene.screenPoints()))
    }
    return
  }
  active.x = event.clientX
  active.y = event.clientY

  if (drag.action === 'pinch') {
    movePinch(event)
    return
  }
  // 多指手势里多出来的手指、或手势已收尾时还按着的手指：不驱动镜头
  if (!ownsGesture(event.pointerId)) return

  const dx = event.clientX - drag.lastX
  const dy = event.clientY - drag.lastY
  drag.lastX = event.clientX
  drag.lastY = event.clientY

  // 位移越过阈值才算拖动
  if (!drag.passed) {
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= drag.threshold) return
    drag.passed = true
    setHover(null)
    setCursor('grabbing')
    // 按住的星球从这一刻起跟着指针走
    if (drag.action === 'planet' && drag.planetId !== null) scene.beginPlanetDrag(drag.planetId)
  }
  // 越过阈值之后拖动被作废（拖星球途中场景重建，按住的那颗星球已经不在了）：剩下的移动什么都不做
  if (!drag.action) return

  if (drag.action === 'planet') {
    // 编辑模式：星球在垂直于视线的平面上跟着指针走，落点按指针的屏幕位置找。
    // 交给星球的是减去抓取偏移之后的指针位置：从标注上起拖时星球也不会跳到指针下
    const ndc = updatePointer({ clientX: event.clientX - drag.grabX, clientY: event.clientY - drag.grabY })
    const at = canvasPoint(event)
    const planetId = drag.planetId
    const homeClusterId = drag.homeClusterId
    if (ndc && at && planetId !== null && homeClusterId !== null) {
      // 星球没跟上指针（射线与拖拽平面没有交点）时落点置空：不能按指针的位置高亮、提交
      const moved = scene.dragPlanetTo(planetId, ndc.x, ndc.y)
      dropClusterId = moved
        ? pickDropTarget(at, scene.screenPoints().clusters, homeClusterId, PICKING.dropTargetPx)
        : null
      scene.setDropTarget(dropClusterId)
    }
    return
  }
  if (drag.action === 'orbit') rig.orbit(dx, dy)
  else rig.pan(dx, dy)
}

// 越过阈值后松开：拖动就此结束。编辑模式下拖了星球的话提交落点（要在清状态之前取出来）。
// 环绕拖动松手后按最近一小段时间的速度继续滑一段；其余拖动（平移、双指、已被作废的）不留余势
const finishDrag = () => {
  const websiteId = drag.action === 'planet' ? drag.planetId : null
  const targetClusterId = dropClusterId
  if (drag.action === 'orbit') rig?.endOrbit()
  else rig?.stopInertia()
  if (drag.action === 'planet') scene?.endDrag()
  endGesture()
  if (websiteId !== null) void applyDrop(websiteId, targetClusterId)
}

// 松开时判定按下时点中的目标还算不算一次点击：指针从按下到松开的位移、目标在这期间的位移都不超过阈值才算。
// 目标当前的屏幕位置取自松开这一刻的 screenPoints()；它已经不在返回里（被隐藏、到了镜头背后）时传 null，不算点击
const resolvePressedClick = (target: PressedTarget, event: PointerEvent, thresholdPx: number): Pick | null => {
  const at = canvasPoint(event)
  if (!at || !scene) return null
  return resolveClick(target, at, screenPositionOf(target.pick, scene.screenPoints()), thresholdPx)
}

// 没越过阈值就松开：左键 / 触屏点按 → 点中星球时普通模式打开网站、编辑模式打开编辑对话框，
// 点中星团时聚焦它；右键 → 右键菜单
const clickAt = (event: PointerEvent) => {
  const button = drag.button
  // 右键菜单按按下时点中的目标弹；左键 / 触屏要先确认这不是一次拖动
  const pick =
    pressed === null ? null : button === 2 ? pressed.pick : resolvePressedClick(pressed, event, drag.threshold)
  endGesture()

  if (button === 2) {
    openMenuAt(pick, event.clientX, event.clientY)
    return
  }
  if (button !== 0) return
  if (pick?.kind === 'cluster') {
    uiStore.focusCategory(pick.id)
    return
  }
  const website = pick?.kind === 'planet' ? findWebsite(pick.id) : undefined
  if (!website) return
  if (uiStore.isEditMode) {
    emit('editWebsite', website)
  } else {
    void websitesStore.recordVisit(website.id)
    window.open(websitesStore.getPreferredUrl(website), '_blank')
  }
}

// 右键菜单：按在星球上是星球菜单，按在星团（轨道盘）上是星团菜单，空白处不弹
const openMenuAt = (pick: Pick, x: number, y: number) => {
  const website = pick?.kind === 'planet' ? findWebsite(pick.id) : undefined
  if (website) {
    openPlanetMenu(website, x, y)
    return
  }

  const category = pick?.kind === 'cluster' ? findCategory(pick.id) : undefined
  if (category) {
    openClusterMenu(category, x, y)
  }
}

const onPointerUp = (event: PointerEvent) => {
  markInput()
  // 先从活动指针表里移除：随后触发的 lostpointercapture 不会再收尾一次
  if (!activePointers.delete(event.pointerId)) return

  // 双指手势里多出来的手指、或手势已经收尾的指针：只出表
  if (ownsGesture(event.pointerId)) {
    if (drag.passed) finishDrag()
    else clickAt(event)
  }
  if (activePointers.size === 0) gestureOver = false

  // 放开捕获放在收尾之后：万一它抛异常，手势也已经收完了
  canvasRef.value?.releasePointerCapture(event.pointerId)
}

// 取消一根指针：让它出活动指针表；它若属于当前手势，拖动不提交、也不留余势
const cancelPointer = (pointerId: number) => {
  if (!activePointers.delete(pointerId)) return
  if (ownsGesture(pointerId)) {
    if (drag.action === 'planet') scene?.endDrag()
    rig?.stopInertia()
    endGesture()
  }
  if (activePointers.size === 0) gestureOver = false
}

// 指针被系统打断（pointercancel）或捕获丢失（lostpointercapture）
const onPointerCancel = (event: PointerEvent) => cancelPointer(event.pointerId)

// 拿不到 pointerup 时的兜底：窗口失焦、标签页隐藏之后，按着的指针不会再有松开事件。
// 活动指针表里的每一根都走一遍取消路径，再把表清空——否则状态会卡住：
// 失焦后没按键移动仍会环绕、光标停在 grabbing、编辑模式拖星球的 node.dragging 没人清、多指时 gestureOver 不复位
const cancelAllPointers = () => {
  for (const pointerId of [...activePointers.keys()]) cancelPointer(pointerId)
  activePointers.clear()
  gestureOver = false
  gestureActive.value = false
  setCursor('grab')
  // 悬停也一并清掉：之后没有按键的移动不一定再来，星球提示会一直留在屏幕上
  clearHover()
}

// 标签页隐藏：与窗口失焦同样处理，并暂停渲染（标签页不可见时不出帧）。
// 再次可见时恢复：先把 lastTime 重置——隐藏期间 requestAnimationFrame 不回调，不重置的话
// 恢复后第一帧的 dt 会被钳到 0.1 秒，镜头跳一下
const onVisibilityChange = () => {
  if (document.visibilityState === 'hidden') {
    cancelAllPointers()
    scene?.renderPaused(true)
    return
  }
  if (scene) {
    lastTime = performance.now()
    scene.renderPaused(false)
  }
}

// 指针离开画布：没有指针按着时清掉悬停与提示。
// 按着的时候指针已被捕获，拖动会一直持续到画布外松开，所以这里不动
const onPointerLeave = () => {
  if (activePointers.size === 0) clearHover()
}

// 滚轮：朝指针所在的位置推进 / 后退。
// 监听挂在根元素上（不是画布）：指针停在标注节点上时滚轮事件不经过画布，挂在画布上就不缩放了
const onWheel = (event: WheelEvent) => {
  markInput()
  event.preventDefault()
  const ndc = updatePointer(event)
  rig?.zoom(event.deltaY > 0 ? CAMERA.wheelZoomStep : 1 / CAMERA.wheelZoomStep, ndc?.x ?? 0, ndc?.y ?? 0)
}

// 原生右键菜单各平台触发时机不同（有的在按下时、有的在松开时）：这里只拦掉浏览器自己的菜单。
// 星图的右键菜单在右键没拖动就松开时由 onPointerUp 弹出
const onContextMenu = (event: MouseEvent) => {
  event.preventDefault()
}

// 双击没有点中任何东西的位置：飞回全景，不管当前是否聚焦；点中了东西就不处理。
// 聚焦中：清掉聚焦状态，store 的监听会飞回全景（只飞这一次）。
// 没聚焦：focusedCategoryId 本来就是 null，改它不会触发监听，所以直接飞——
// 否则镜头被转过之后双击空白处什么都不发生
const onDoubleClick = (event: MouseEvent) => {
  markInput()
  const at = canvasPoint(event)
  if (!at || !scene || !rig) return
  if (pickOnScreen(at, scene.screenPoints()) !== null) return
  if (uiStore.focusedCategoryId !== null) uiStore.focusCategory(null)
  else rig.flyTo(scene.focusView(null).state)
}

// Esc（焦点不在输入框 / 文本域里时）：右键菜单开着 → 只关菜单，星图不退出聚焦；
// 否则正在聚焦某个星团 → 飞回全景
const onKeyDown = (event: KeyboardEvent) => {
  markInput()
  // 亮度面板开着时 Esc 归面板（关面板），星图的「退出聚焦」不响应
  if (uiStore.brightnessPanelVisible) return
  if (event.key !== 'Escape') return
  const target = event.target
  if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) return
  if (menu.value.visible) {
    menu.value.visible = false
    return
  }
  if (uiStore.focusedCategoryId !== null) uiStore.focusCategory(null)
}

// ============ 菜单 ============
const openPlanetMenu = (website: Website, x: number, y: number) => {
  const items: ContextMenuItem[] = [
    {
      label: '打开网站',
      icon: 'open_in_new',
      action: () => {
        void websitesStore.recordVisit(website.id)
        window.open(websitesStore.getPreferredUrl(website), '_blank')
      }
    }
  ]

  if (website.back_url) {
    items.push({
      label: '打开备用链接',
      icon: 'link',
      action: () => {
        void websitesStore.recordVisit(website.id)
        window.open(website.back_url!, '_blank')
      }
    })
  }

  items.push({
    label: '检测连接',
    icon: 'wifi_tethering',
    action: () => {
      void websitesStore.checkWebsiteConnection(website)
    }
  })

  items.push({
    label: '重新获取图标',
    icon: 'refresh',
    action: () => {
      void handleRefreshIcon(website)
    }
  })

  items.push({
    label: '编辑',
    icon: 'edit',
    action: () => emit('editWebsite', website)
  })

  items.push({
    label: '删除',
    icon: 'delete',
    danger: true,
    action: () => {
      void handleDeleteWebsite(website)
    }
  })

  menu.value = { visible: true, position: { x, y }, items }
}

// 重新抓取图标：后端同步探测主/备链接并下载（可能耗时数秒），
// 期间菜单已关闭，用 toast 提示进行中；结果按「icon 是否变化」区分成败
// 注意必须在请求前快照旧 icon：website 是 store 里的响应式引用，
// store 更新 icon 后 website.icon 跟着变，请求后再比就恒等了（首版 bug：抓取成功也报失败）
const refreshingIconId = ref<number | null>(null)
const handleRefreshIcon = async (website: Website) => {
  if (refreshingIconId.value !== null) return
  refreshingIconId.value = website.id
  const previousIcon = website.icon
  toastStore.info(`正在重新获取「${website.name}」的图标...`)
  try {
    const updated = await websitesStore.refreshWebsiteIcon(website.id)
    if (updated && updated.icon && updated.icon !== previousIcon) {
      toastStore.success(`「${website.name}」的图标已更新`)
    } else {
      toastStore.warning(`未能获取「${website.name}」的图标，已保留原图标`)
    }
  } catch (error) {
    toastStore.error('重新获取图标失败', (error as Error).message)
  } finally {
    refreshingIconId.value = null
  }
}

const openClusterMenu = (category: Category, x: number, y: number) => {
  const items: ContextMenuItem[] = [
    {
      label: '添加网站',
      icon: 'add',
      action: () => emit('addWebsite', category.id)
    },
    {
      label: '修改分类',
      icon: 'tune',
      action: () => emit('editCategory', category)
    },
    {
      label: '删除分类',
      icon: 'delete',
      danger: true,
      action: () => {
        void handleDeleteCategory(category)
      }
    }
  ]

  menu.value = { visible: true, position: { x, y }, items }
}

const handleDeleteWebsite = async (website: Website) => {
  const confirmed = await toastStore.confirm({
    title: '删除网站',
    message: `确定要删除「${website.name}」吗？`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'error'
  })

  if (!confirmed) return

  try {
    await websitesStore.deleteWebsite(website.id)
    toastStore.success('网站删除成功')
  } catch (error) {
    toastStore.error('删除网站失败', (error as Error).message)
  }
}

const handleDeleteCategory = async (category: Category) => {
  const confirmed = await toastStore.confirm({
    title: '删除分类',
    message: `确定要删除「${category.name}」星团吗？这将删除其中的所有星球。`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'error'
  })

  if (!confirmed) return

  try {
    await websitesStore.deleteCategory(category.id)
    toastStore.success('分类删除成功')
  } catch (error) {
    toastStore.error('删除分类失败', (error as Error).message)
  }
}

// ============ 拖拽落点 ============
// 每颗星球的提交排成一队：上一次提交还没结束又拖了它一次时，等上一次结束再做这一次——
// 不并发（两次请求谁后到谁赢），也不丢弃
const dropQueue = new Map<number, Promise<void>>()

// 提交一次拖放：把 websiteId 挪进 targetCategoryId。不抛出：失败时自己还原、提示、同步
const commitDrop = async (websiteId: number, targetCategoryId: number): Promise<void> => {
  // 这颗星球还在不在，按轮到它的时候算（排在它前面的那次提交期间可能被删掉）
  const moved = findWebsite(websiteId)
  if (!moved) return

  // 三维下拖放只指明目标星团：sort_order 只是热度并列时的次序，被拖的这颗排在并列项的最后
  // （目标星团里其余星球的最小排序号再减 10，一颗都没有时取 10），其余星球的排序号不动。
  // 所以只给被拖的这一颗发请求，不把整个星团重排一遍
  let lowest: number | null = null
  for (const site of websitesStore.websites) {
    if (site.category_id !== targetCategoryId || site.id === websiteId) continue
    lowest = lowest === null ? site.sort_order || 0 : Math.min(lowest, site.sort_order || 0)
  }
  const patch = { category_id: targetCategoryId, sort_order: lowest === null ? 10 : lowest - 10 }

  // 本地先改：下一次重建就把星球放进新星团，松手后不会先弹回原轨道、等请求成功才过去
  const previous = { category_id: moved.category_id, sort_order: moved.sort_order }
  Object.assign(moved, patch)
  try {
    await websitesStore.updateWebsite(websiteId, patch)
    toastStore.success('星球已移动')
  } catch {
    // 没挪成：把本地的那两个字段还原，再同步一次
    Object.assign(moved, previous)
    toastStore.error('星球移动失败', '请刷新后重试')
    await websitesStore.fetchWebsites()
  }
}

const applyDrop = (websiteId: number, targetCategoryId: number | null): void => {
  if (targetCategoryId === null) return
  // 接在这颗星球的队尾
  const turn = (dropQueue.get(websiteId) ?? Promise.resolve()).then(() => commitDrop(websiteId, targetCategoryId))
  dropQueue.set(websiteId, turn)
  // 轮到它并做完之后出队；commitDrop 不抛出，turn 不会拒绝
  void turn.then(() => {
    if (dropQueue.get(websiteId) === turn) dropQueue.delete(websiteId)
  })
}

// ============ 生命周期 ============
onMounted(() => {
  const canvas = canvasRef.value
  const root = rootRef.value
  if (!canvas || !root) return

  const created = new StarScene(canvas)
  scene = created
  created.resize(root.clientWidth, root.clientHeight)
  created.setEditMode(uiStore.isEditMode)

  // DOM 标注图层：要在 rebuild 之前挂上，rebuild 的末尾就把标注清单交给它。
  // 悬停与按下都走画布那一套（标注等同它的目标）：图层只带着 key 转过来，这里换回目标
  const labelHost = labelHostRef.value
  if (labelHost) {
    const labels = created.attachLabels(labelHost)
    labels.onPointerDown = (event, key) => {
      const pick = parseLabelKey(key)
      if (pick) onPointerDown(event, pick)
    }
    // 有指针按着时不认标注的悬停：拖动途中节点从指针下面经过，不该把悬停抢过去
    labels.onHover = key => {
      if (activePointers.size > 0) return
      setHover(key ? parseLabelKey(key) : null)
    }
    // 瞄准框图层：挂同一个宿主上，z-index 在标注图层之上（Reticle.ts 里自己写高）。
    // 本任务先不接锁定数据——没有 show 调用，瞄准框不出现；Task 4/6 接锁定与清除
    created.attachReticle(labelHost)
    created.attachReticlePulse(labelHost)
  }
  rebuild()
  sceneReady.value = true
  if (!rig) return

  lastTime = performance.now()
  rafId = requestAnimationFrame(animate)

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('lostpointercapture', onPointerCancel)
  canvas.addEventListener('pointerleave', onPointerLeave)
  root.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', onContextMenu)
  canvas.addEventListener('dblclick', onDoubleClick)
  // Esc 在 window 上监听：焦点落在画布之外（比如侧边栏的按钮上）时也要能回到全景
  window.addEventListener('keydown', onKeyDown)
  // 拿不到 pointerup 时的兜底：窗口失焦、标签页隐藏（隐藏时同时暂停渲染）
  window.addEventListener('blur', cancelAllPointers)
  document.addEventListener('visibilitychange', onVisibilityChange)
  // 切走标签页再切回来：输入计时清零（§5.13——否则每次切回来画面都在转）
  document.addEventListener('visibilitychange', () => { markInput() })

  // 尺寸变了，HUD 面板在画布里的位置也跟着变：等这一轮布局落定（nextTick）再量。
  // 宽高比变了，全景距离与聚焦距离都跟着变，镜头要重新取景：
  // - 聚焦中、聚焦的星团还在、镜头正停在规范聚焦状态上（用户没环绕、缩放过）：直接跳到新的规范聚焦状态。
  //   「是不是停在规范聚焦状态上」必须在 resize 之前判断——之后场景按新的宽高比算，取到的已经是新的规范状态。
  //   用 jumpTo 不用 flyTo：flyTo 是固定时长的缓动，每次调用都从当前位置重新起飞，拖动窗口时镜头会停在原地；
  // - 停在全景上：下一帧 animate 里的 setBounds 会把目标距离换成新的全景距离，镜头平滑跟过去；
  // - 镜头被用户挪开过：不动它
  resizeObserver = new ResizeObserver(() => {
    const focusId = uiStore.focusedCategoryId
    const view = focusId !== null ? created.focusView(focusId) : null
    // 聚焦的星团不在（或被隐藏）时 focusView 给的是全景状态，不算停在规范聚焦状态上
    const atFocusView = rig !== null && view !== null && view.clusterId !== null && sameView(rig.goal(), view.state)

    created.resize(root.clientWidth, root.clientHeight)
    if (rig && focusId !== null && atFocusView) rig.jumpTo(created.focusView(focusId).state)
    void nextTick(measureLabelBlocks)
  })
  resizeObserver.observe(root)

  // HUD 面板在字体加载完成之后重量一次：图例、编辑模式提示里文字的尺寸要等字体就位才定得下来
  // （标注节点已经这么做了，见 LabelLayer）。字体早就加载完了尺寸就不会再变，不必挂回调
  if (document.fonts.status === 'loading') {
    void document.fonts.ready.then(() => nextTick(measureLabelBlocks))
  }

  // 遥测的节流更新（阶段 5）：500ms 一次；立即先出一份
  updateTelemetry()
  telemetryTimer = window.setInterval(updateTelemetry, TELEMETRY.updateIntervalMs)

  // 开发钩子：浏览器控制台里用 __starmap.rig / __starmap.scene 查看镜头与场景
  if (import.meta.env.DEV) {
    window.__starmap = { rig, scene: created }
  }
})

onBeforeUnmount(() => {
  window.clearInterval(telemetryTimer)
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  resizeObserver = null

  const canvas = canvasRef.value
  canvas?.removeEventListener('pointerdown', onPointerDown)
  canvas?.removeEventListener('pointermove', onPointerMove)
  canvas?.removeEventListener('pointerup', onPointerUp)
  canvas?.removeEventListener('pointercancel', onPointerCancel)
  canvas?.removeEventListener('lostpointercapture', onPointerCancel)
  canvas?.removeEventListener('pointerleave', onPointerLeave)
  rootRef.value?.removeEventListener('wheel', onWheel)
  canvas?.removeEventListener('contextmenu', onContextMenu)
  canvas?.removeEventListener('dblclick', onDoubleClick)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('blur', cancelAllPointers)
  document.removeEventListener('visibilitychange', onVisibilityChange)

  scene?.dispose()
  scene = null
  rig = null

  if (import.meta.env.DEV) {
    delete window.__starmap
  }
})

// ============ store 监听 ============
// 网站那一段带着网站名：改名也要触发重建，场景里存的才是新名字。
// 分类段带 visible 位：侧边栏或快速定位恢复显示时立刻触发一次重建——
// 场景的组是 setData 按 visible 建的（隐藏的占位不可见），不重建的话恢复显示后组仍不可见
const structureKey = computed(() => {
  const categories = websitesStore.categories
    .map(category => `${category.id}:${category.name}:${category.icon ?? ''}:${websitesStore.isCategoryHidden(category.id) ? 0 : 1}`)
    .join('|')
  const sites = websitesStore.websites
    .map(site => `${site.id}:${site.name}:${site.category_id ?? ''}:${site.url}:${site.back_url ?? ''}:${site.icon ?? ''}:${site.icon_url ?? ''}:${site.sort_order ?? 0}`)
    .join('|')
  return `${categories}##${sites}`
})

const statusKey = computed(() =>
  websitesStore.websites
    .map(site => `${site.id}:${site.connectionStatus?.urlStatus ?? 'untested'}`)
    .join('|')
)

// 聚焦标牌的数据：聚焦着的星团的名称、星球数与各状态的数量，圆点用星团主色；
// 没聚焦，或者聚焦的星团不在场景里 / 被隐藏时为 null（标牌不显示）。
// 先读 statusKey 与 structureKey 建立依赖：场景里的状态与名字是它们的监听更新的（监听先于渲染执行），
// 之后重算时取到的才是更新后的值
const focusPlaque = computed(() => {
  void statusKey.value
  void structureKey.value
  const id = uiStore.focusedCategoryId
  if (id === null || !sceneReady.value || !scene) return null
  const summary = scene.clusterSummary(id)
  return summary ? { ...summary, accent: accentForCategory(id) } : null
})

watch(structureKey, () => rebuild())
watch(statusKey, () =>
  scene?.setStatuses(
    websitesStore.websites.map(site => ({
      id: site.id,
      status: site.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED
    }))
  )
)
// HUD 面板显示 / 隐藏 / 内容变了，它盖住标注的范围就变了：等 DOM 更新完（post）再量一次
watch(
  [() => uiStore.focusedCategoryId, () => uiStore.isEditMode, statusKey, structureKey],
  () => {
    void nextTick(measureLabelBlocks)
  },
  { flush: 'post' }
)
// 搜索词变化：去抖（SEARCH.debounceMs，120ms 内连续输入只在停顿后重算）后重算筛选集并应用到场景。
// 只在停顿后跑 matchTargets；rebuild 不重算（见 applySearchFilter）。
// 查询词被清空（Esc、手动删空）时同时解除锁定——设计 §5.8 清除段：「Esc 或清空输入框 →
// 瞄准框淡出、恢复原状」。带词输入则保留锁定与筛选（§5.8：可以用 ↑↓ 逐个查看）
let searchDebounceTimer = 0
watch(
  () => websitesStore.searchQuery,
  (query, oldQuery) => {
    window.clearTimeout(searchDebounceTimer)
    // 搜索开始（空 → 有词的瞬间）：在画布顶部中心荡一次雷达波（阶段 5，§5.9-7）。
    // 搜索框在画布外的 Header 里，画布内取顶部中心近似（脉冲的目标是「搜索发生了」的反馈）
    if (oldQuery.trim() === '' && query.trim() !== '' && scene) {
      const rect = canvasRef.value?.getBoundingClientRect()
      if (rect) scene.pulseAt(rect.width / 2, 56, '#63b774')
    }
    if (query.trim() === '') {
      // 清除不需要等去抖：立刻恢复原状（列表由 Header 关、镜头停在原地）
      searchFilter = null
      applySearchFilter()
      uiStore.setLockedPlanet(null)
      return
    }
    searchDebounceTimer = window.setTimeout(() => {
      recomputeSearchFilter()
      applySearchFilter()
    }, SEARCH.debounceMs)
  }
)
onBeforeUnmount(() => window.clearTimeout(searchDebounceTimer))
watch(() => uiStore.isEditMode, on => scene?.setEditMode(on))
// 快速定位的锁定变化（uiStore.requestLocate 写入）：场景侧记下锁定对；建立锁定时等重建 settle 后
// 飞到定位视角，解除时收掉瞄准框。镜头不在监听里飞——锁定也可能伴随隐藏星团恢复显示触发的重建，
// 飞行必须等星球节点存在（重建完成后），见 nextTick 的说明
watch(() => uiStore.lockedPlanet, entry => {
  if (!scene) return
  scene.setLockedPlanet(entry?.planetId ?? null, entry?.clusterId ?? null)
  if (entry) {
    // 锁定对悬空（星球此刻不在场景里——setLockedPlanet 的安全网已整对置 null）时不飞：
    // 正常路径下隐藏星团恢复显示触发的重建由 structureKey 监听同步执行（watch 按注册顺序跑，
    // structureKey 的监听先注册先跑，rebuild 同步完成），到这里星球节点已就位
    if (scene.lockedPlanetTarget() === null) return
    // nextTick 等这轮响应式更新落定后飞：星球节点存在，focusPlanetView 取到的世界坐标
    // 与 setLockedPlanet 校验的是同一份场景；重建（若发生）也已同步完成
    void nextTick(() => {
      if (!scene || !rig || uiStore.lockedPlanet === null) return
      // 瞄准框：show 在这里调（场景侧只管每帧跟随，show / hide 归编排，见 StarScene.updateReticle）
      const locked = uiStore.lockedPlanet
      scene.reticle?.show(locked.name, locked.host)
      // 搜索脉冲（阶段 5）：定位时在星球当前的屏幕位置荡一次（星球主色）
      const planet = scene.screenPoints().planets.find(p => p.clusterId === locked.clusterId)
      const target = planet ?? null
      const rect = canvasRef.value?.getBoundingClientRect()
      const point = target
        ? { x: target.x, y: target.y }
        : { x: (rect?.width ?? 0) / 2, y: (rect?.height ?? 0) / 2 }
      scene.pulseAt(point.x, point.y, undefined)
      rig.flyTo(scene.focusPlanetView(locked.planetId))
    })
  } else {
    scene.reticle?.hide()
  }
})
watch(() => uiStore.focusedCategoryId, id => {
  // 聚焦状态先告诉场景（聚焦中不排星团标注），再看镜头动不动。
  // 聚焦星团时清掉锁定（设计 §5.8：星团行 = 聚焦该星团，聚焦不锁星球）。清锁定在这里做、
  // 不只在 requestLocate 的星团行分支做：侧边栏点分类（Sidebar.handleFocus 直接 focusCategory）
  // 是第二条进入聚焦的路，两条路都要清——监听覆盖所有入口
  if (id !== null && uiStore.lockedPlanet !== null) uiStore.setLockedPlanet(null)
  if (!scene) return
  scene.setFocus(id)
  if (!rig) return
  const view = scene.focusView(id)
  // 要聚焦的星团不在场景里：镜头不动
  if (id !== null && view.clusterId === null) return
  rig.flyTo(view.state)
})

// ============ HUD 遥测（阶段 5，§5.9-9） ============
// 跃迁 = 一次镜头飞行（rig.isFlying() 的上升沿——一处检测覆盖全部 flyTo 调用点）。
// 只在内存计数，不落库；遥测串每 0.5 秒节流更新（不逐帧 set 触发 Vue 重渲染）
const wasFlying = ref(false)
const jumpCount = ref(0)
const telemetry = ref('')
let telemetryTimer = 0
// 更新遥测串（节流调用）
const updateTelemetry = () => {
  const clusters = websitesStore.visibleCategories.length
  const planets = websitesStore.websites.filter(site =>
    site.category_id !== undefined && websitesStore.visibleCategories.some(c => c.id === site.category_id)
  ).length
  telemetry.value = `星团 ${clusters} · 星球 ${planets} · 跃迁 ${jumpCount.value}`
}

// ============ 形态切换与闲置巡航（阶段 4，设计 §5.13） ============
// 缩放驱动的形态判定（开关关闭时）：z < 0.5 摊平、z > 0.75 恢复立体，中间缓冲带保持当前目标（滞后）；
// 闲置 60 秒进入巡航：保存当前视角与形态 → 平面先展开 → 全景环绕 1°/s；任何输入 1 秒飞回。

// 最近一次输入的时间戳：指针 / 滚轮 / 键盘 / 触屏的监听里都会刷新
let lastInputAt = performance.now()
// 巡航状态
let cruising = false
// 进入巡航时保存的视角与形态目标（退出时恢复）
let savedCameraState: CameraState | null = null
let savedFlatnessTarget: number | null = null
// 巡航环绕的角速度（弧度/秒）：每帧从 FORM 读（亮度面板的「巡航速度」滑杆运行时覆盖 FORM）
// 形态的当前目标（滞后判定用）：0 = 立体，1 = 平面
let flatnessTarget = 0
// 巡航恢复的飞行（退出时 1 秒飞回保存视角）
let cruiseRecovering = false

// 输入监听里统一刷新的入口
const markInput = () => {
  lastInputAt = performance.now()
  if (cruising && !cruiseRecovering) exitCruise()
}

// 巡航的阻塞条件（§5.13 第 3 条）：编辑模式、搜索有词、有锁定、右键菜单开、指针按着
const cruiseBlockers = (): CruiseBlockers => ({
  editMode: uiStore.isEditMode,
  hasSearchQuery: websitesStore.searchQuery.trim() !== '',
  hasLockedPlanet: uiStore.lockedPlanet !== null,
  menuOpen: menu.value.visible || uiStore.brightnessPanelVisible,
  pointersDown: activePointers.size > 0
})

// 进入巡航：保存当前视角与形态目标；平面状态先展开回立体；飞到全景后开始环绕
const enterCruise = () => {
  if (!scene || !rig) return
  cruising = true
  savedCameraState = rig.current()
  savedFlatnessTarget = flatnessTarget
  // 平面状态先展开回立体（§5.13：平面状态下先展开回立体，再退到全景环绕）
  if (flatnessTarget !== 0) {
    flatnessTarget = 0
    scene.setFlatnessTarget(0)
  }
  // 飞到全景（1 秒内到——之后开始环绕；飞完由 animate 里的环绕分支接管）
  rig.flyTo(scene.focusView(null).state, FORM.recoverSeconds)
}

// 退出巡航：1 秒内飞回保存的视角、恢复该视角对应的形态（§5.13 第 2 条）
const exitCruise = () => {
  if (!scene || !rig || savedCameraState === null) return
  cruising = false
  cruiseRecovering = true
  rig.flyTo(savedCameraState, FORM.recoverSeconds)
  scene.setFlatnessTarget(savedFlatnessTarget ?? 0)
  flatnessTarget = savedFlatnessTarget ?? 0
  // 飞完解除恢复标记（flyTo 是固定时长缓动，recoverSeconds 后到位）
  window.setTimeout(() => { cruiseRecovering = false }, FORM.recoverSeconds * 1000)
}

// 形态判定（非巡航时每帧在 animate 里调）：z 阈值 + 缓冲带滞后；开关打开时恒立体
const updateFlatnessTarget = () => {
  if (!scene || !rig) return
  if (uiStore.always3D) {
    if (flatnessTarget !== 0) {
      flatnessTarget = 0
      scene.setFlatnessTarget(0)
    }
    return
  }
  const z = rig.zoomRatio()
  if (z < FORM.flatBelowZoom && flatnessTarget !== 1) {
    flatnessTarget = 1
    scene.setFlatnessTarget(1)
  } else if (z > FORM.solidAboveZoom && flatnessTarget !== 0) {
    flatnessTarget = 0
    scene.setFlatnessTarget(0)
  }
  // 缓冲带内保持当前目标（滞后判定）
}

// 巡航每帧的推进（animate 里调）：进入检查 + 全景环绕
const updateCruise = () => {
  if (!scene || !rig) return
  if (!cruising) {
    // 不在巡航：检查该不该进入（恢复中的飞回不重入）
    if (!cruiseRecovering && shouldEnterCruise((performance.now() - lastInputAt) / 1000, cruiseBlockers())) {
      enterCruise()
    }
    return
  }
  // 巡航中：全景环绕（恒定角速度；直接推目标方位角——rig.orbit 是像素口径且会记流水算余势，
  // 巡航的匀速环绕不该带余势）
  rig.cruiseSpin((FORM.cruiseSpeedDegPerSec * Math.PI) / 180)
}

// ============ 排名迁移（阶段 3，设计 §5.7） ============
// 热度变化（recordVisit 的乐观更新与接口回写都写 store）→ 去抖 0.5 秒 → 算迁移 →
// 空闲（无悬停、无按住、无飞行）则立即执行，否则排队、等空闲 0.4 秒后执行（合并取最后）。
// 打开页面 / 重建不迁移：rebuild 之后刷新快照即可（快照即「上次排名」的输入）。

// 上次排名的输入快照：rebuild 完成后刷新；迁移计算拿它与当前输入比
let lastRankingInput: { planets: PlanetRankInput[]; categories: MigrationCategory[]; clusterOfPlanet: Map<number, number> } | null = null
// 排队中的迁移（合并取最后）与其解析时的排名快照：执行时快照必须跟 batch 走——
// 若用「执行时的现值排名」刷新，排队窗口里排名又变过（连续点击）的话，快照与
// 场景实际落到的槽位脱节，下一次迁移的 from 槽位就错了，星球会停在错误位置上互相重叠
let pendingMigration: { batch: ResolvedMigration; input: ReturnType<typeof buildRankingInput> } | null = null
// 「空闲 0.4 秒」的判定计时器
let migrationIdleTimer = 0
// 热度去抖计时器
let heatDebounceTimer = 0

// 从 store 组装迁移计算的输入（星球输入与归属）
const buildRankingInput = () => {
  const planets: PlanetRankInput[] = []
  const clusterOfPlanet = new Map<number, number>()
  const categoryIds = new Set(websitesStore.categories.map(category => category.id))
  for (const site of websitesStore.websites) {
    if (site.category_id === undefined || !categoryIds.has(site.category_id)) continue
    planets.push({ id: site.id, heat: site.heat ?? 0, heatAt: parseHeatAt(site.heat_at), sortOrder: site.sort_order ?? 0 })
    clusterOfPlanet.set(site.id, site.category_id)
  }
  const categories: MigrationCategory[] = websitesStore.categories.map(category => ({
    id: category.id,
    sortOrder: category.sort_order ?? 0,
    visible: !websitesStore.isCategoryHidden(category.id)
  }))
  return { planets, categories, clusterOfPlanet }
}

// 空闲判定：无悬停、无按住、无飞行（§5.7：指针正悬停或按在某个目标上、镜头正在飞行时，迁移先排队）
const isIdleForMigration = (): boolean =>
  hover === null && activePointers.size === 0 && (rig === null || !rig.isFlying())

// 执行迁移：把解析好的清单交给场景，并刷新快照（迁移后「上次排名」就是这次的 after）
const runMigrations = (batch: ResolvedMigration, input: ReturnType<typeof buildRankingInput>) => {
  if (!scene) return
  scene.planetMigrations(batch.planets)
  scene.clusterMigrations(batch.clusters)
  lastRankingInput = input
}

// 热度变化 → 去抖 → 计算与排队
watch(
  () => websitesStore.websites.map(site => `${site.id}:${site.heat ?? 0}`).join('|'),
  () => {
    window.clearTimeout(heatDebounceTimer)
    heatDebounceTimer = window.setTimeout(() => {
      if (!scene) return
      const current = buildRankingInput()
      if (lastRankingInput === null) {
        // 还没有快照（首次加载）：只记录，不迁移
        lastRankingInput = current
        return
      }
      const resolved = resolveMigrations({
        before: lastRankingInput.planets,
        after: current.planets,
        categories: current.categories,
        clusterOfPlanet: current.clusterOfPlanet,
        now: Date.now()
      })
      lastRankingInput = current
      if (resolved.planets.length === 0 && resolved.clusters.length === 0) {
        // 没有迁移（变化不足阈值 / 只是无关星球的并列变化）：当前排名就是最新事实，
        // 快照必须跟上——不刷新的话下一次变化拿的 before 是更旧的排名，
        // 算出的「旧槽位」会与场景节点的实际槽位脱节（实测：5.51 超出阈值那轮互换没执行就是这个原因）
        lastRankingInput = current
        return
      }
      if (isIdleForMigration()) {
        runMigrations(resolved, current)
        return
      }
      // 忙：排队合并，等空闲
      // 排队合并：同一次忙窗口里热度可能连变多次，最终名次才有意义——按 id 取最后一条
      //（mergeMigrations 返回的 clusters 不带 toPosition，这里手动把 toPosition 从两份清单里挑最后）
      // 排队的 input 用 resolved 的 after 排名（执行时快照跟 batch 走，见 pendingMigration 注释）
      const queuedInput = current
      pendingMigration = pendingMigration === null
        ? { batch: resolved, input: queuedInput }
        : {
            batch: {
              planets: mergeMigrations(pendingMigration.batch, resolved).planets,
              clusters: [...pendingMigration.batch.clusters.filter(c => !resolved.clusters.some(n => n.id === c.id)), ...resolved.clusters]
            },
            input: queuedInput
          }
      window.clearTimeout(migrationIdleTimer)
      migrationIdleTimer = window.setTimeout(function check() {
        if (!scene) return
        if (isIdleForMigration() && pendingMigration !== null) {
          const { batch, input } = pendingMigration
          pendingMigration = null
          runMigrations(batch, input)
          // 排队窗口里排名可能又变过（batch 的槽位是解析时的状态）：现值排名若与
          // batch 快照不同，补 resolve 一轮接续迁移——不补的话星球停在旧槽位，
          // 与后续迁移的目标槽位重叠（实测「点击升番后重叠」的根因）
          const followUpInput = buildRankingInput()
          const followUp = resolveMigrations({
            before: input.planets,
            after: followUpInput.planets,
            categories: followUpInput.categories,
            clusterOfPlanet: followUpInput.clusterOfPlanet,
            now: Date.now()
          })
          if (followUp.planets.length > 0 || followUp.clusters.length > 0) {
            if (isIdleForMigration()) {
              runMigrations(followUp, followUpInput)
            } else {
              pendingMigration = { batch: followUp, input: followUpInput }
              migrationIdleTimer = window.setTimeout(check, MIGRATION.idleSeconds * 1000)
            }
          }
          return
        }
        // 还忙：继续等（§5.7 的「空闲 0.4 秒后执行」——每次检查重排 0.4s）
        migrationIdleTimer = window.setTimeout(check, MIGRATION.idleSeconds * 1000)
      }, MIGRATION.idleSeconds * 1000)
    }, 500)
  }
)
onBeforeUnmount(() => {
  window.clearTimeout(heatDebounceTimer)
  window.clearTimeout(migrationIdleTimer)
})
</script>
