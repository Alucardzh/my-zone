<template>
  <header class="flex-shrink-0 z-10 flex items-center justify-between px-4 sm:px-6 lg:px-8 py-3 sm:py-4 glass-card border-b border-slate-200/50 dark:border-slate-700/50 mx-3 mt-5 rounded-xl">
    <!-- Search -->
    <div class="flex items-center gap-2 sm:gap-3 flex-1 max-w-xl">
      <!-- Search Mode Selector -->
      <select
        v-model="searchMode"
        class="form-select rounded-xl border-slate-300 bg-white/80 dark:bg-slate-800/80 text-slate-900 dark:text-white text-sm py-2.5 pl-3 pr-8 font-medium backdrop-blur-sm border-slate-200/50 dark:border-slate-700/50 focus:ring-2 focus:ring-primary/50 transition-all hidden sm:block"
      >
        <option value="local">本地</option>
        <option value="baidu">百度</option>
        <option v-if="searxngAvailable" value="searxng">SearXNG</option>
      </select>
  
      <!-- Mobile Search Mode Selector (Icon) -->
      <button
        v-if="searchMode !== 'local'"
        @click="cycleSearchMode"
        class="sm:hidden flex items-center justify-center w-10 h-10 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 transition-colors touch-target"
        :title="searchMode === 'baidu' ? '百度搜索' : searchMode === 'searxng' ? 'SearXNG 搜索' : '本地搜索'"
      >
        <span class="material-symbols-outlined text-xl">
          {{ searchMode === 'baidu' ? 'travel_explore' : searchMode === 'searxng' ? 'search' : 'search' }}
        </span>
      </button>
  
      <!-- Search Input -->
      <div class="relative w-full">
        <span class="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500">
          search
        </span>
        <input
          v-model="searchQuery"
          class="glass-input w-full rounded-xl border-slate-200/50 dark:border-slate-700/50 bg-white/60 dark:bg-slate-800/60 pl-11 pr-4 py-2.5 text-slate-900 dark:text-white dark:placeholder-slate-500 focus:ring-2 focus:ring-primary/50 transition-all font-medium"
          :placeholder="getSearchPlaceholder()"
          type="search"
          @keyup.enter="handleSearch"
        />
      </div>
    </div>
  
    <!-- User Actions -->
    <div class="flex items-center gap-2 sm:gap-3 ml-3">
      <!-- Theme Toggle -->
      <button
        class="flex items-center justify-center w-10 h-10 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 transition-all touch-target backdrop-blur-sm"
        :title="`当前: ${themeStore.themeMode === 'light' ? '浅色' : themeStore.themeMode === 'dark' ? '深色' : '自动'}模式`"
        @click="themeStore.toggleTheme()"
      >
        <span class="material-symbols-outlined text-lg">
          {{ themeStore.themeMode === 'light' ? 'light_mode' : themeStore.themeMode === 'dark' ? 'dark_mode' : 'auto_mode' }}
        </span>
      </button>
  
      <!-- Card Display Mode Toggle -->
      <button
        class="flex items-center justify-center w-10 h-10 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 transition-all touch-target backdrop-blur-sm"
        :title="getCardModeTitle()"
        @click="toggleCardDisplayMode"
      >
        <span class="material-symbols-outlined text-lg">
          {{ uiStore.cardDisplayMode === 'card' ? 'grid_view' : uiStore.cardDisplayMode === 'mini' ? 'view_compact' : 'apps' }}
        </span>
      </button>
  
      <!-- Settings/Edit Mode Toggle -->
      <button
        :class="[
          'flex items-center justify-center w-10 h-10 rounded-xl transition-all touch-target',
          uiStore.isEditMode
            ? 'bg-primary text-white shadow-lg shadow-primary/30 hover:bg-primary/90'
            : 'bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 backdrop-blur-sm'
        ]"
        :title="uiStore.isEditMode ? '退出编辑模式' : '进入编辑模式'"
        @click="toggleEditMode"
      >
        <span class="material-symbols-outlined text-xl">
          {{ uiStore.isEditMode ? 'done' : 'edit' }}
        </span>
      </button>
  
      <!-- User Avatar with Menu -->
      <div ref="userMenuRef" class="relative">
        <button
          class="size-10 rounded-xl bg-cover bg-center hover:ring-2 hover:ring-primary/50 transition-all focus:ring-2 focus:ring-primary/50 border-2 border-white/20 dark:border-slate-700/50 shadow-lg"
          :style="{ backgroundImage: `url(${userAvatar})` }"
          @click="toggleUserMenu"
        >
          <span v-if="!userAvatar" class="material-symbols-outlined text-2xl text-slate-400">account_circle</span>
        </button>
  
        <!-- User Menu Dropdown -->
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
            class="absolute right-0 mt-3 w-56 rounded-xl glass-card py-2 shadow-2xl z-50 border-slate-200/50 dark:border-slate-700/50"
          >
            <!-- User Info -->
            <div class="px-4 py-3 border-b border-slate-200/50 dark:border-slate-700/50">
              <p class="text-sm font-semibold text-slate-900 dark:text-white">
                {{ authStore.user?.name || 'User' }}
              </p>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {{ authStore.user?.email || '' }}
              </p>
            </div>
  
            <!-- Menu Items -->
            <div class="py-2">
              <button
                class="w-full px-4 py-2.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors flex items-center gap-3 font-medium"
                @click="handleExport"
              >
                <span class="material-symbols-outlined text-lg">download</span>
                <span>导出收藏</span>
              </button>
              <button
                class="w-full px-4 py-2.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors flex items-center gap-3 font-medium"
                @click="triggerFileInput"
              >
                <span class="material-symbols-outlined text-lg">upload</span>
                <span>导入收藏</span>
              </button>
              <button
                class="w-full px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50/80 dark:hover:bg-red-900/20 transition-colors flex items-center gap-3 font-medium"
                @click="handleLogout"
              >
                <span class="material-symbols-outlined text-lg">logout</span>
                <span>退出登录</span>
              </button>
            </div>
  
            <!-- 隐藏的文件输入框 -->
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
import { useThemeStore } from '@/stores/theme'
import { useToastStore } from '@/stores/toast'
import { dumpWebsitesApi, loadWebsitesApi } from '@/api/websites'
import { checkSearXNGHealth, getSearXNGConfig } from '@/api/system'
import { useClickOutside } from '@/composables/useClickOutside'
  
const router = useRouter()
const websitesStore = useWebsitesStore()
const authStore = useAuthStore()
const uiStore = useUIStore()
const themeStore = useThemeStore()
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
      return '搜索书签...'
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
  
const toggleEditMode = () => {
  uiStore.toggleEditMode()
}
  
const toggleCardDisplayMode = () => {
  uiStore.toggleCardDisplayMode()
}
  
const getCardModeTitle = () => {
  const modeMap = {
    card: '切换显示模式（当前：常规卡片）',
    mini: '切换显示模式（当前：迷你卡片）',
    aggregate: '切换显示模式（当前：聚合模式）'
  }
  return modeMap[uiStore.cardDisplayMode]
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