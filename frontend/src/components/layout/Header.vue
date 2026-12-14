<template>
  <header class="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
    <!-- 左侧：展开侧边栏 + 搜索 -->
    <div class="pointer-events-auto flex flex-1 items-center gap-2 sm:gap-3">
      <!-- 展开侧边栏 -->
      <button
        v-if="uiStore.isSidebarCollapsed"
        class="flex size-10 flex-shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1c]/80 text-slate-300 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white"
        title="展开侧边栏"
        @click="uiStore.showSidebar()"
      >
        <span class="material-symbols-outlined text-lg">menu</span>
      </button>

      <!-- 搜索模式 -->
      <select
        v-model="searchMode"
        class="hidden flex-shrink-0 cursor-pointer rounded-full border border-white/10 bg-[#0a0f1c]/80 px-4 py-2.5 text-sm font-medium text-slate-200 backdrop-blur-md transition-colors hover:border-white/20 focus:outline-none sm:block"
      >
        <option value="local">本地</option>
        <option value="baidu">百度</option>
        <option v-if="searxngAvailable" value="searxng">SearXNG</option>
      </select>

      <!-- 移动端搜索模式切换 -->
      <button
        v-if="searchMode !== 'local'"
        class="flex size-10 flex-shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1c]/80 text-slate-200 backdrop-blur-md sm:hidden"
        :title="searchMode === 'baidu' ? '百度搜索' : 'SearXNG 搜索'"
        @click="cycleSearchMode"
      >
        <span class="material-symbols-outlined text-xl">travel_explore</span>
      </button>

      <!-- 搜索框 -->
      <div class="relative w-full max-w-md">
        <span class="material-symbols-outlined pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">
          search
        </span>
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          class="w-full rounded-full border border-white/10 bg-[#0a0f1c]/80 py-2.5 pl-11 pr-4 text-sm font-medium text-slate-100 placeholder-slate-500 backdrop-blur-md transition-colors focus:border-primary-400 focus:outline-none"
          :placeholder="getSearchPlaceholder()"
          type="search"
          @keydown="onSearchKeydown"
          @keyup.enter="handleSearch"
        />

        <!-- 快速定位结果列表（仅本地模式）：状态圆点 + 高亮名字 + 右侧所属星团；星团行用主色圆点 + 「星团」角标。
             最多 SEARCH.maxRows 行，超出部分容器内滚动 -->
        <div
          v-show="showSearchResults"
          class="absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-white/10 bg-[#0a0f1c]/95 py-2 shadow-2xl backdrop-blur-xl"
        >
          <!-- 空态：设计文档没规定无结果时的样式，这里选一行提示——比悄悄关掉列表更能给输入反馈 -->
          <p v-if="searchResults.length === 0" class="px-4 py-3 text-sm text-slate-500">没有匹配的星球</p>
          <button
            v-for="(row, index) in searchResults"
            :key="`${row.target.kind}-${row.target.id}`"
            type="button"
            :class="[
              'flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors',
              index === activeRowIndex ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5'
            ]"
            @click="activateRow(row)"
          >
            <span
              v-if="row.target.kind === 'cluster'"
              class="size-2 flex-shrink-0 rounded-full"
              :style="{ backgroundColor: accentForCategory(row.target.id), boxShadow: `0 0 8px ${accentForCategory(row.target.id)}` }"
            ></span>
            <span v-else :class="['size-2 flex-shrink-0 rounded-full', statusDotClass(row.target.id)]"></span>
            <span class="min-w-0 flex-1 truncate">
              <template v-for="(part, partIndex) in highlightParts(row.label, searchQuery.trim())" :key="partIndex">
                <mark v-if="part.hit" class="bg-transparent font-semibold text-primary-400">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </span>
            <span
              v-if="row.target.kind === 'cluster'"
              class="flex-shrink-0 rounded-full border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-400"
            >星团</span>
            <span class="max-w-32 flex-shrink-0 truncate text-xs text-slate-500">{{ row.sublabel }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 右侧：检测连接 / 编辑模式 / 用户 -->
    <div class="pointer-events-auto flex items-center gap-2">
      <!-- 星图亮度设置面板（2026-12-14）：齿轮开面板 -->
      <button
        class="flex size-10 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1c]/80 text-slate-300 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white"
        title="星图亮度设置"
        @click="uiStore.showBrightnessPanel()"
      >
        <span class="material-symbols-outlined text-lg">settings</span>
      </button>

      <!-- 手动检测链接连通性 -->
      <button
        class="flex size-10 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1c]/80 text-slate-300 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
        :title="isCheckingConnections ? `检测中 ${checkProgress.done}/${checkProgress.total}` : '检测链接连通性'"
        :disabled="isCheckingConnections"
        @click="handleCheckConnections"
      >
        <span
          :class="['material-symbols-outlined text-lg', statusIconClass]"
        >network_check</span>
      </button>

      <!-- 编辑模式开关 -->
      <button
        :class="[
          'flex size-10 items-center justify-center rounded-full border transition-all backdrop-blur-md',
          uiStore.isEditMode
            ? 'border-primary-400 bg-primary-600/80 text-white shadow-[0_0_20px_rgba(66,155,88,0.5)]'
            : 'border-white/10 bg-[#0a0f1c]/80 text-slate-300 hover:border-white/20 hover:text-white'
        ]"
        :title="uiStore.isEditMode ? '退出编辑模式' : '进入编辑模式'"
        @click="uiStore.toggleEditMode()"
      >
        <span class="material-symbols-outlined text-xl">
          {{ uiStore.isEditMode ? 'done' : 'edit' }}
        </span>
      </button>

      <!-- 用户头像与菜单 -->
      <div ref="userMenuRef" class="relative">
        <button
          class="size-10 rounded-full border-2 border-white/20 bg-cover bg-center shadow-md transition-all hover:ring-2 hover:ring-primary-400/50"
          :style="{ backgroundImage: `url(${userAvatar})` }"
          @click="toggleUserMenu"
        >
          <span v-if="!userAvatar" class="material-symbols-outlined text-2xl text-slate-400">account_circle</span>
        </button>

        <Transition
          enter-active-class="transition ease-out duration-200"
          enter-from-class="opacity-0 scale-95 translate-y-2"
          enter-to-class="opacity-100 scale-100 translate-y-0"
          leave-active-class="transition ease-in duration-150"
          leave-from-class="opacity-100 scale-100 translate-y-0"
          leave-to-class="opacity-0 scale-95 translate-y-2"
        >
          <div
            v-if="showUserMenu"
            class="absolute right-0 mt-3 w-56 overflow-hidden rounded-2xl border border-white/10 bg-[#0a0f1c]/95 py-2 shadow-2xl backdrop-blur-xl"
          >
            <div class="border-b border-white/10 px-4 py-3">
              <p class="text-sm font-semibold text-white">
                {{ authStore.user?.name || 'User' }}
              </p>
              <p class="mt-0.5 text-xs text-slate-400">
                {{ authStore.user?.email || '' }}
              </p>
            </div>

            <div class="py-2">
              <button
                class="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-white/10"
                @click="handleExport"
              >
                <span class="material-symbols-outlined text-lg">download</span>
                <span>导出收藏</span>
              </button>
              <button
                class="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-white/10"
                @click="triggerFileInput"
              >
                <span class="material-symbols-outlined text-lg">upload</span>
                <span>导入收藏</span>
              </button>
              <button
                class="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-red-400 transition-colors hover:bg-red-500/10"
                @click="handleLogout"
              >
                <span class="material-symbols-outlined text-lg">logout</span>
                <span>退出登录</span>
              </button>
            </div>

            <input
              ref="fileInputRef"
              type="file"
              accept=".json"
              class="hidden"
              @change="handleFileChange"
            />
          </div>
        </Transition>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useWebsitesStore } from '@/stores/websites'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import { dumpWebsitesApi, loadWebsitesApi } from '@/api/websites'
import { checkSearXNGHealth, getSearXNGConfig } from '@/api/system'
import { useClickOutside } from '@/composables/useClickOutside'
import { ConnectionStatus, type Category } from '@/types'
import { matchTargets, highlightParts, type SearchTarget, type SearchResult } from '@/components/galaxy/core/search'
import { parseHeatAt } from '@/components/galaxy/core/heat'
import { STATUS_DOT } from '@/components/galaxy/core/statusColors'
import { accentForCategory } from '@/components/galaxy/accents'
import { SEARCH } from '@/components/galaxy/settings'

const router = useRouter()
const websitesStore = useWebsitesStore()
const authStore = useAuthStore()
const uiStore = useUIStore()
const toastStore = useToastStore()

// 搜索模式：本地、百度或 SearXNG
const searchMode = ref<'local' | 'baidu' | 'searxng'>('local')

// SearXNG 可用性
const searxngAvailable = ref(false)
const searxngUrl = ref('')

// 外部搜索的独立搜索词
const externalSearchQuery = ref('')

const searchQuery = computed({
  get: () => {
    if (searchMode.value === 'baidu' || searchMode.value === 'searxng') {
      return externalSearchQuery.value
    }
    return websitesStore.searchQuery
  },
  set: (value) => {
    if (searchMode.value === 'baidu' || searchMode.value === 'searxng') {
      externalSearchQuery.value = value
    } else {
      websitesStore.searchQuery = value
    }
  }
})

// 移动端切换搜索模式
const cycleSearchMode = () => {
  const modes: Array<'local' | 'baidu' | 'searxng'> = ['local', 'baidu']
  if (searxngAvailable.value) {
    modes.push('searxng')
  }

  const currentIndex = modes.indexOf(searchMode.value)
  const nextIndex = (currentIndex + 1) % modes.length
  searchMode.value = modes[nextIndex]
}

// 检查 SearXNG 健康状态
const checkSearXNGAvailability = async () => {
  try {
    const health = await checkSearXNGHealth()
    searxngAvailable.value = health.available

    if (health.available) {
      const config = await getSearXNGConfig()
      if (config) {
        const currentHost = window.location.hostname
        const protocol = window.location.protocol
        const urlParts = config.external_url.match(/:(\d+)/)
        const port = urlParts ? urlParts[1] : '8080'
        searxngUrl.value = `${protocol}//${currentHost}:${port}`
      }
    } else {
      if (searchMode.value === 'searxng') {
        searchMode.value = 'local'
      }
    }
  } catch (error) {
    console.error('Failed to check SearXNG availability:', error)
    searxngAvailable.value = false
  }
}

const getSearchPlaceholder = () => {
  switch (searchMode.value) {
    case 'local':
      return '搜索星球...'
    case 'baidu':
      return '百度搜索...'
    case 'searxng':
      return 'SearXNG 搜索...'
    default:
      return '搜索...'
  }
}

watch(searchMode, (newMode, oldMode) => {
  if (oldMode === 'local' && (newMode === 'baidu' || newMode === 'searxng')) {
    websitesStore.searchQuery = ''
  } else if ((oldMode === 'baidu' || oldMode === 'searxng') && newMode === 'local') {
    externalSearchQuery.value = ''
  }
})

const handleSearch = () => {
  const query = externalSearchQuery.value.trim()

  if (searchMode.value === 'baidu' && query) {
    window.open(`https://www.baidu.com/s?wd=${encodeURIComponent(query)}`, '_blank')
  } else if (searchMode.value === 'searxng' && query) {
    if (searxngUrl.value) {
      window.open(`${searxngUrl.value}/search?q=${encodeURIComponent(query)}`, '_blank')
    }
  }
}

// ============ 快速定位（设计 §5.8，仅本地模式） ============
const searchInputRef = ref<HTMLInputElement>()

/** 列表高亮行：写经 uiStore.searchActiveRow（Task 6 的编排要读它），读走本地视图 */
const activeRowIndex = computed(() => Math.min(uiStore.searchActiveRow, Math.max(searchResults.value.length - 1, 0)))

/** 状态圆点的类名：取自 core/statusColors.ts 的共用色表（与 GalaxyView 图例同源） */
const statusDotClass = (websiteId: number): string => {
  const site = websitesStore.websites.find(w => w.id === websiteId)
  return STATUS_DOT[site?.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED]
}

/** 主机名（给锁定条目用）；解析失败时退化用整个字符串，与 core/search.ts 的 planetUrlText 同口径 */
/** 搜索目标从 store 全量构造：被隐藏星团的星球也进列表（hiddenCluster 标记），预览沙盒的模拟数据照常工作 */
const buildSearchTargets = (): { planets: SearchTarget[]; clusters: SearchTarget[] } => {
  const planets: SearchTarget[] = []
  const clusters: SearchTarget[] = []

  const categoryById = new Map<number, Category>()
  for (const category of websitesStore.categories) {
    categoryById.set(category.id, category)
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
    const category = categoryById.get(categoryId)
    if (!category) continue

    const cluster = clusters.find(c => c.id === categoryId)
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

const searchResults = computed<SearchResult[]>(() => {
  const query = websitesStore.searchQuery.trim()
  if (searchMode.value !== 'local' || query === '') return []
  const { planets, clusters } = buildSearchTargets()
  return matchTargets(query, planets, clusters, Date.now()).slice(0, SEARCH.maxRows)
})

// 列表显隐只看本地模式与搜索词：无结果时显示空态（设计未规定，选「空态提示」而非隐藏，见模板注释）
const showSearchResults = computed(() => searchMode.value === 'local' && websitesStore.searchQuery.trim() !== '')

// 查询词或模式变化 → 高亮行归 0（默认高亮第一行）
watch([() => websitesStore.searchQuery, searchMode], () => {
  uiStore.searchActiveRow = 0
})

/** ↑↓ 移动高亮（循环）；挂在搜索框的 keydown 上。
 * 移动后对该行调 requestLocate：设计 §5.8「可以用 ↑↓ 逐个查看各个匹配项，镜头跟着飞」——
 * 高亮行即当前锁定（星球行换锁定 + 飞行，星团行聚焦），已锁定的行不动（再按 Enter 才打开） */
const moveActiveRow = (delta: number) => {
  const total = searchResults.value.length
  if (total === 0) return
  uiStore.searchActiveRow = (uiStore.searchActiveRow + delta + total) % total
  const row = searchResults.value[uiStore.searchActiveRow]
  if (row && !isRowLocked(row)) locate(row)
}

/** 这一行是否就是当前锁定的星球（星球行按 id + 星团 id 双字段比） */
const isRowLocked = (row: SearchResult): boolean => {
  const locked = uiStore.lockedPlanet
  return (
    row.target.kind === 'planet' &&
    locked !== null &&
    locked.planetId === row.target.id &&
    locked.clusterId === row.target.clusterId
  )
}

/**
 * 定位一行（Enter 与点击共用）：统一交给 uiStore.requestLocate——
 * 它只改 store 状态（锁定星球 / 聚焦星团 / 隐藏星团恢复显示），
 * 场景动作（镜头飞行、瞄准框）由 GalaxyView 的 store 监听完成，Header 不碰场景。
 * 高亮行已是锁定的星球 → 打开它（与星球单击同一路径，设计 §5.8「再按回车打开」）。
 */
const locate = (row: SearchResult) => {
  if (isRowLocked(row)) {
    // 再按回车打开：优先访 URL + 记录访问
    const website = websitesStore.websites.find(w => w.id === row.target.id)
    if (website) {
      void websitesStore.recordVisit(website.id)
      window.open(websitesStore.getPreferredUrl(website), '_blank')
    }
    return
  }
  uiStore.requestLocate(row)
}

/**
 * 结果行点击 = 同 Enter。点击后焦点落在行按钮上，↑↓ 与继续输入就到不了输入框
 * （Task 5 审查 Minor ③）：动作做完把焦点还给输入框
 */
const activateRow = (row: SearchResult) => {
  locate(row)
  searchInputRef.value?.focus()
}

/** 搜索框的键盘：↑↓ 移动高亮、Enter 定位/打开、Esc 清除。百度 / SearXNG 模式不拦 Enter（外部行为与现状一致） */
const onSearchKeydown = (event: KeyboardEvent) => {
  if (searchMode.value !== 'local') return

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (searchResults.value.length === 0) return
    event.preventDefault() // 光标别在输入框里乱跑
    moveActiveRow(event.key === 'ArrowDown' ? 1 : -1)
    return
  }

  if (event.key === 'Enter') {
    // store 里的高亮行下标未经钳制（钳制只在 activeRowIndex 的读侧）：自防越界（Task 5 审查 Minor ⑤）
    const row = searchResults.value[Math.min(uiStore.searchActiveRow, searchResults.value.length - 1)]
    if (row) locate(row)
    return
  }

  if (event.key === 'Escape') {
    // type="search" 的浏览器自带清空发生在我们之后：先自己清，随后 preventDefault 阻掉默认清空，避免清到 externalQuery
    // （实际清的就是 websitesStore.searchQuery——searchQuery computed 在本地模式写的正是它）
    event.preventDefault()
    clearSearch()
  }
}

/** Esc / 清空输入框：列表关闭、高亮归 0、瞄准框解除（场景恢复由 Task 6 的监听完成，镜头停在原地） */
const clearSearch = () => {
  websitesStore.searchQuery = ''
  uiStore.searchActiveRow = 0
  uiStore.setLockedPlanet(null)
}

// Ctrl/Cmd+K 或 / 聚焦搜索框：window 级监听（挂载注册、卸载摘除）。
// / 仅在目标不是输入框/文本域时拦截——在别的输入框里打字不能被抢走
const onWindowKeydown = (event: KeyboardEvent) => {
  const target = event.target
  const inEditable =
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    searchInputRef.value?.focus()
    return
  }

  if (event.key === '/' && !inEditable) {
    event.preventDefault()
    searchInputRef.value?.focus()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onWindowKeydown)
  checkSearXNGAvailability()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown)
})

const userAvatar = computed(() => {
  return authStore.user?.avatar || 'https://ui-avatars.com/api/?name=User&background=1173d4&color=fff'
})

const showUserMenu = ref(false)
const fileInputRef = ref<HTMLInputElement>()
const userMenuRef = ref<HTMLElement | null>(null)

useClickOutside(userMenuRef, () => {
  showUserMenu.value = false
})

// 手动检测所有星球的连通性
const isCheckingConnections = computed(() => websitesStore.isCheckingConnections)
const checkProgress = computed(() => websitesStore.checkProgress)

/**
 * 连通性按钮的颜色状态（2026-12-14 用户设计）：
 * - 检测中：红白绿三色循环闪烁（不旋转）
 * - 未检测过（从没测过 / 上轮没测完）：白色
 * - 测完且全部可连接：绿色常显
 * - 测完但有不可连接的：红色常显
 */
const statusIconClass = computed(() => {
  if (isCheckingConnections.value) return 'conn-checking'
  // 本轮结果：以所有星球的检测状态为准
  const sites = websitesStore.websites
  if (sites.length === 0) return 'conn-idle'
  const statuses = sites.map(site => site.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED)
  if (statuses.every(status => status === ConnectionStatus.UNTESTED)) return 'conn-idle' // 全未测
  if (statuses.every(status => status === ConnectionStatus.AVAILABLE || status === ConnectionStatus.BACKUP_AVAILABLE)) return 'conn-ok'
  if (statuses.includes(ConnectionStatus.UNAVAILABLE)) return 'conn-fail'
  // 有部分未测 / 检测中的混合态：按白色处理
  return 'conn-idle'
})

const handleCheckConnections = async () => {
  if (isCheckingConnections.value) return

  const total = websitesStore.websites.length
  if (total === 0) {
    toastStore.info('没有可检测的星球')
    return
  }

  toastStore.info(`正在检测 ${total} 个星球的连通性...`, '检测中', 1500)

  try {
    await websitesStore.checkAllWebsitesConnection()
    toastStore.success('检测完成，星球已更新状态')
  } catch (error) {
    console.error('连接检测失败:', error)
    toastStore.error('连接检测失败')
  }
}

const toggleUserMenu = () => {
  showUserMenu.value = !showUserMenu.value
}

const triggerFileInput = () => {
  fileInputRef.value?.click()
}

const handleFileChange = async (event: Event) => {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]

  if (!file) return

  await handleImport(file)
  target.value = ''
}

const handleImport = async (file: File) => {
  try {
    if (!file.name.endsWith('.json')) {
      toastStore.error('请选择 JSON 格式的文件')
      return
    }

    await loadWebsitesApi(file)
    toastStore.success('导入成功')
    showUserMenu.value = false
    await websitesStore.fetchWebsites()
  } catch (error) {
    console.error('导入失败:', error)
    toastStore.error(error instanceof Error ? error.message : '导入失败')
  }
}

const handleExport = async () => {
  try {
    const blob = await dumpWebsitesApi()
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url

    const date = new Date().toISOString().split('T')[0]
    link.download = `websites_export_${date}.json`

    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)

    toastStore.success('导出成功')
    showUserMenu.value = false
  } catch (error) {
    console.error('导出失败:', error)
    toastStore.error(error instanceof Error ? error.message : '导出失败')
  }
}

const handleLogout = () => {
  authStore.logout()
  router.push('/login')
}
</script>
