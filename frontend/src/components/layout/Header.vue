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
          v-model="searchQuery"
          class="w-full rounded-full border border-white/10 bg-[#0a0f1c]/80 py-2.5 pl-11 pr-4 text-sm font-medium text-slate-100 placeholder-slate-500 backdrop-blur-md transition-colors focus:border-primary-400 focus:outline-none"
          :placeholder="getSearchPlaceholder()"
          type="search"
          @keyup.enter="handleSearch"
        />
      </div>
    </div>

    <!-- 右侧：检测连接 / 编辑模式 / 用户 -->
    <div class="pointer-events-auto flex items-center gap-2">
      <!-- 手动检测链接连通性 -->
      <button
        class="flex size-10 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1c]/80 text-slate-300 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
        :title="isCheckingConnections ? `检测中 ${checkProgress.done}/${checkProgress.total}` : '检测链接连通性'"
        :disabled="isCheckingConnections"
        @click="handleCheckConnections"
      >
        <span :class="['material-symbols-outlined text-lg', isCheckingConnections ? 'animate-spin' : '']">refresh</span>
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
import { computed, ref, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useWebsitesStore } from '@/stores/websites'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import { dumpWebsitesApi, loadWebsitesApi } from '@/api/websites'
import { checkSearXNGHealth, getSearXNGConfig } from '@/api/system'
import { useClickOutside } from '@/composables/useClickOutside'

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

onMounted(() => {
  checkSearXNGAvailability()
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
