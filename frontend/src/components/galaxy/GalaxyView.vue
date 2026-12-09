<template>
  <div ref="rootRef" class="relative h-full w-full overflow-hidden select-none">
    <canvas ref="canvasRef" class="block h-full w-full touch-none outline-none"></canvas>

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

    <!-- 空状态 -->
    <div
      v-if="!hasClusters"
      class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-center"
    >
      <span class="material-symbols-outlined text-5xl text-slate-600">hub</span>
      <p class="text-base font-medium text-slate-300">还没有星团</p>
      <p class="max-w-xs text-sm text-slate-500">
        展开左上角菜单，点击「添加分类」创建第一个星团
      </p>
    </div>

    <!-- 编辑模式提示 -->
    <div
      v-if="uiStore.isEditMode"
      class="pointer-events-none absolute left-1/2 top-20 z-10 -translate-x-1/2 rounded-full border border-primary-400/40 bg-primary-900/40 px-4 py-1.5 text-xs text-primary-200 backdrop-blur-md"
    >
      编辑模式：点击星球编辑 · 拖拽星球可移动到其他星团 · 右键打开菜单
    </div>

    <!-- 回到全景 -->
    <button
      v-if="uiStore.focusedCategoryId !== null"
      class="absolute bottom-5 left-5 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-[#0a0f1c]/80 px-4 py-2 text-sm text-slate-200 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white"
      @click="uiStore.focusCategory(null)"
    >
      <span class="material-symbols-outlined text-lg">zoom_out_map</span>
      <span>回到全景</span>
    </button>

    <!-- 图例 -->
    <div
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
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useWebsitesStore } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import { ConnectionStatus, type Category, type Website } from '@/types'
import ContextMenu, { type ContextMenuItem } from '@/components/common/ContextMenu.vue'
import { parseHeatAt } from './core/heat'
import type { Pick } from './core/picking'
import { CameraRig } from './core/cameraRig'
import { StarScene, type SceneData, type SceneWebsite } from './scene/StarScene'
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

const STATUS_DOT: Record<ConnectionStatus, string> = {
  [ConnectionStatus.UNTESTED]: 'bg-slate-400',
  [ConnectionStatus.CHECKING]: 'bg-amber-400 animate-pulse',
  [ConnectionStatus.AVAILABLE]: 'bg-emerald-400',
  [ConnectionStatus.BACKUP_AVAILABLE]: 'bg-emerald-400 ring-2 ring-sky-400',
  [ConnectionStatus.UNAVAILABLE]: 'bg-slate-600'
}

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

// 搜索淡化：有搜索词时只有名字里带着它的星球保持亮度
const searchKeepIds = (): ReadonlySet<number> | null => {
  const query = websitesStore.searchQuery.trim().toLowerCase()
  if (!query) return null
  return new Set(
    websitesStore.websites
      .filter(site => site.name.toLowerCase().includes(query))
      .map(site => site.id)
  )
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

// 当前悬停的目标：现在只有星球会留在这里（星团的悬停在 Task 11 接入），提示也只在悬停星球时出现
let hover: Pick = null

// 拖拽 / 点击状态
const pointer = {
  down: false,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  moved: false,
  dragCandidateId: null as number | null,
  dragging: false,
  panning: false
}
let dropClusterId: number | null = null

// 重建场景后的镜头规则（保留用户的镜头意图）：
// 1. 重建之前停在全景上 → 飞到新的全景（空星图里新建第一个分类时，镜头才不会贴在它上面）；
// 2. 聚焦中的星团还在 → 飞到它的位置；
// 3. 其余情况镜头保持不动，只靠每帧的 setBounds 把目标距离收进新的范围。
// 首次构建时镜头状态机按当时的星图范围创建，镜头直接就位。
const rebuild = () => {
  if (!scene) return

  // 「是不是停在全景上」要拿重建前的全景状态来比，所以在重建场景之前先记下来
  const wasOverview = rig?.isAtOverview() ?? false

  scene.setData(buildSceneData())
  scene.setDimmed(searchKeepIds())

  // 旧对象连同它们的悬停、拖拽状态一起作废
  clearHover()
  pointer.dragCandidateId = null
  pointer.dragging = false
  dropClusterId = null
  scene.endDrag()

  const view = scene.focusView(uiStore.focusedCategoryId)
  if (!rig) {
    rig = new CameraRig(scene.bounds())
    scene.rig = rig
    rig.setLens((scene.camera.fov * Math.PI) / 180, scene.camera.aspect)
    rig.jumpTo(view.state)
  } else if (view.clusterId !== null || wasOverview) {
    // 聚焦的星团还在：飞到它那里；之前停在全景：此时 view.state 就是新的全景
    rig.flyTo(view.state)
  }
  // 其余情况不在这里动镜头：目标距离由每帧的 setBounds 收进新的范围
  //
  // 聚焦中的星团已经不在了：清掉聚焦状态，「回到全景」按钮随之消失。
  // 这次清空会触发 focusedCategoryId 的监听，镜头顺路飞回全景（原本聚焦的对象没了，没有可保留的意图）
  if (view.clusterId === null && uiStore.focusedCategoryId !== null) uiStore.focusCategory(null)
}

// ============ 动画循环 ============
const animate = (now: number) => {
  rafId = requestAnimationFrame(animate)
  if (!scene || !rig) return

  const dt = Math.min((now - lastTime) / 1000, 0.1)
  lastTime = now

  // 镜头：范围 → 视场 → 推进一帧 → 写进相机
  rig.setBounds(scene.bounds())
  rig.setLens((scene.camera.fov * Math.PI) / 180, scene.camera.aspect)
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

const setHover = (next: Pick) => {
  if (samePick(hover, next)) return

  const info = next?.kind === 'planet' ? tooltipInfo(next.id) : null
  hover = info ? next : null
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
  setCursor(info ? 'pointer' : 'grab')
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
const updatePointer = (event: PointerEvent | MouseEvent): { x: number; y: number } | null => {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return null
  return {
    x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((event.clientY - rect.top) / rect.height) * 2 + 1
  }
}

const onPointerDown = (event: PointerEvent) => {
  if (event.button !== 0) return
  const ndc = updatePointer(event)
  if (!ndc || !scene) return

  pointer.down = true
  pointer.moved = false
  pointer.startX = event.clientX
  pointer.startY = event.clientY
  pointer.lastX = event.clientX
  pointer.lastY = event.clientY
  pointer.dragCandidateId = null
  pointer.dragging = false
  pointer.panning = false

  const pick = scene.pickByRay(ndc.x, ndc.y)
  if (pick?.kind === 'planet' && uiStore.isEditMode) {
    pointer.dragCandidateId = pick.id
  }
  canvasRef.value?.setPointerCapture(event.pointerId)
}

const onPointerMove = (event: PointerEvent) => {
  const ndc = updatePointer(event)
  if (!ndc || !scene || !rig) return

  if (!pointer.down) {
    setHover(scene.pickByRay(ndc.x, ndc.y))
    return
  }

  const dx = event.clientX - pointer.lastX
  const dy = event.clientY - pointer.lastY
  pointer.lastX = event.clientX
  pointer.lastY = event.clientY

  if (!pointer.moved && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 6) {
    pointer.moved = true
    if (pointer.dragCandidateId !== null) {
      pointer.dragging = true
      setHover(null)
    } else {
      pointer.panning = true
      setCursor('grabbing')
    }
  }

  // 编辑模式：沿星系平面拖动星球
  if (pointer.dragging && pointer.dragCandidateId !== null) {
    dropClusterId = scene.dragPlanetOnPlane(pointer.dragCandidateId, ndc.x, ndc.y)
    scene.setDropTarget(dropClusterId)
    return
  }

  if (pointer.panning) {
    rig.pan(dx, dy)
  }
}

const onPointerUp = (event: PointerEvent) => {
  if (!pointer.down) return
  pointer.down = false
  canvasRef.value?.releasePointerCapture(event.pointerId)

  if (pointer.dragging && pointer.dragCandidateId !== null) {
    // 落点要在清状态之前取出来：applyDrop 要用的是松开那一刻的目标星团
    const websiteId = pointer.dragCandidateId
    const targetClusterId = dropClusterId
    scene?.endDrag()
    pointer.dragCandidateId = null
    pointer.dragging = false
    dropClusterId = null
    void applyDrop(websiteId, targetClusterId)
    return
  }

  if (pointer.panning) {
    pointer.panning = false
    setCursor('grab')
    return
  }

  if (!pointer.moved) {
    const ndc = updatePointer(event)
    const pick = ndc && scene ? scene.pickByRay(ndc.x, ndc.y) : null
    const website = pick?.kind === 'planet' ? findWebsite(pick.id) : undefined
    if (website) {
      if (uiStore.isEditMode) {
        emit('editWebsite', website)
      } else {
        void websitesStore.recordVisit(website.id)
        window.open(websitesStore.getPreferredUrl(website), '_blank')
      }
    }
  }
}

const onWheel = (event: WheelEvent) => {
  event.preventDefault()
  rig?.zoom(event.deltaY > 0 ? 1.12 : 0.89)
}

const onContextMenu = (event: MouseEvent) => {
  event.preventDefault()
  const ndc = updatePointer(event)
  const pick = ndc && scene ? scene.pickByRay(ndc.x, ndc.y) : null

  const website = pick?.kind === 'planet' ? findWebsite(pick.id) : undefined
  if (website) {
    openPlanetMenu(website, event.clientX, event.clientY)
    return
  }

  const category = pick?.kind === 'cluster' ? findCategory(pick.id) : undefined
  if (category) {
    openClusterMenu(category, event.clientX, event.clientY)
  }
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
const applyDrop = async (websiteId: number, targetCategoryId: number | null) => {
  if (targetCategoryId === null) return
  const moved = findWebsite(websiteId)
  if (!moved) return

  const siblings = websitesStore.websites
    .filter(site => site.category_id === targetCategoryId && site.id !== websiteId)
    .sort((a, b) => (b.sort_order || 0) - (a.sort_order || 0))

  const ordered = [...siblings, moved]
  const updates = ordered
    .map((site, index) => ({
      id: site.id,
      sort_order: (ordered.length - index) * 10,
      category_id: targetCategoryId
    }))
    .filter(update => {
      const current = websitesStore.websites.find(site => site.id === update.id)
      return !!current && (current.sort_order !== update.sort_order || current.category_id !== update.category_id)
    })

  if (updates.length === 0) return

  const results = await Promise.allSettled(
    updates.map(update =>
      websitesStore.updateWebsite(update.id, {
        sort_order: update.sort_order,
        category_id: update.category_id
      })
    )
  )

  const failed = results.filter(result => result.status === 'rejected').length
  if (failed > 0) {
    toastStore.error(`${failed} 个星球移动失败`, '请刷新后重试')
    await websitesStore.fetchWebsites()
  } else {
    toastStore.success('星球已移动')
  }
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
  rebuild()
  if (!rig) return

  lastTime = performance.now()
  rafId = requestAnimationFrame(animate)

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', onContextMenu)

  resizeObserver = new ResizeObserver(() => created.resize(root.clientWidth, root.clientHeight))
  resizeObserver.observe(root)

  // 开发钩子：浏览器控制台里用 __starmap.rig / __starmap.scene 查看镜头与场景
  if (import.meta.env.DEV) {
    window.__starmap = { rig, scene: created }
  }
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  resizeObserver = null

  const canvas = canvasRef.value
  canvas?.removeEventListener('pointerdown', onPointerDown)
  canvas?.removeEventListener('pointermove', onPointerMove)
  canvas?.removeEventListener('pointerup', onPointerUp)
  canvas?.removeEventListener('pointercancel', onPointerUp)
  canvas?.removeEventListener('wheel', onWheel)
  canvas?.removeEventListener('contextmenu', onContextMenu)

  scene?.dispose()
  scene = null
  rig = null

  if (import.meta.env.DEV) {
    delete window.__starmap
  }
})

// ============ store 监听 ============
const structureKey = computed(() => {
  const categories = websitesStore.visibleCategories
    .map(category => `${category.id}:${category.name}:${category.icon ?? ''}`)
    .join('|')
  const sites = websitesStore.websites
    .map(site => `${site.id}:${site.category_id ?? ''}:${site.url}:${site.back_url ?? ''}:${site.icon ?? ''}:${site.sort_order ?? 0}`)
    .join('|')
  return `${categories}##${sites}`
})

const statusKey = computed(() =>
  websitesStore.websites
    .map(site => `${site.id}:${site.connectionStatus?.urlStatus ?? 'untested'}`)
    .join('|')
)

watch(structureKey, () => rebuild())
watch(statusKey, () =>
  scene?.setStatuses(
    websitesStore.websites.map(site => ({
      id: site.id,
      status: site.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED
    }))
  )
)
watch(() => websitesStore.searchQuery, () => scene?.setDimmed(searchKeepIds()))
watch(() => uiStore.isEditMode, on => scene?.setEditMode(on))
watch(() => uiStore.focusedCategoryId, id => {
  if (!scene || !rig) return
  const view = scene.focusView(id)
  // 要聚焦的星团不在场景里：镜头不动
  if (id !== null && view.clusterId === null) return
  rig.flyTo(view.state)
})
</script>
