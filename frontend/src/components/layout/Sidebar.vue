<template>
  <aside
    :class="[
      'sticky top-0 h-screen flex-shrink-0 flex flex-col transition-all duration-300 rounded-xl',
      'glass-card border border-slate-200/50 dark:border-slate-700/50 border-r-0 border-t-0 border-b-0',
      'ml-3 mt-5',
      uiStore.isSidebarCollapsed ? 'w-16 px-2' : 'w-64 px-3'
    ]"
  >
    <!-- Logo 和折叠按钮 - 固定在顶部 -->
    <div class="flex items-center justify-between py-4 flex-shrink-0">
      <div v-if="!uiStore.isSidebarCollapsed" class="flex items-center gap-2.5 px-1">
        <div class="flex items-center justify-center size-8 rounded-xl bg-gradient-to-br from-primary to-primary/80 text-white shadow-lg shadow-primary/30">
          <span class="material-symbols-outlined text-xl">bookmark</span>
        </div>
        <h1 class="text-lg font-bold text-slate-900 dark:text-white">麦粽</h1>
      </div>

      <!-- 折叠/展开按钮 -->
      <button
        :class="[
          'flex items-center justify-center rounded-xl transition-all duration-300',
          uiStore.isSidebarCollapsed
            ? 'mx-auto size-10 bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 text-slate-600 dark:text-slate-400'
            : 'size-8 bg-slate-100/50 dark:bg-slate-800/50 hover:bg-slate-200/50 dark:hover:bg-slate-700/50 text-slate-600 dark:text-slate-400'
        ]"
        @click="uiStore.toggleSidebar()"
        :title="uiStore.isSidebarCollapsed ? '展开侧边栏' : '收起侧边栏'"
      >
        <span class="material-symbols-outlined" :class="uiStore.isSidebarCollapsed ? 'text-xl' : 'text-lg'">
          {{ uiStore.isSidebarCollapsed ? 'menu_open' : 'menu' }}
        </span>
      </button>
    </div>

    <!-- Navigation - 可滚动区域 -->
    <nav class="space-y-1.5 flex-1 overflow-y-auto py-2">
      <div
        v-for="category in websitesStore.categories"
        :key="category.id"
        class="group relative"
      >
        <a
          :href="`#category-${category.id}`"
          :class="[
            'flex items-center rounded-xl transition-all duration-300 relative overflow-hidden',
            uiStore.isSidebarCollapsed ? 'justify-center py-2.5' : 'gap-2.5 px-3 py-2.5',
            activeCategory === category.id
              ? 'bg-gradient-to-r from-primary/20 to-primary/10 text-primary dark:from-primary/30 dark:to-primary/20 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
          ]"
          :title="uiStore.isSidebarCollapsed ? category.name : ''"
          @click.prevent="scrollToCategory(category.id)"
        >
          <!-- Hover Glow Effect (非收起模式) -->
          <div v-if="!uiStore.isSidebarCollapsed && activeCategory !== category.id" class="absolute inset-0 bg-gradient-to-r from-primary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

          <span class="material-symbols-outlined relative z-10" :class="uiStore.isSidebarCollapsed ? 'text-xl' : 'text-lg'">
            {{ category.icon || 'folder' }}
          </span>

          <span v-if="!uiStore.isSidebarCollapsed" class="flex-1 font-medium relative z-10 text-sm">
            {{ category.name }}
          </span>

          <!-- Eye Icon Toggle (visible when not collapsed) -->
          <button
            v-if="!uiStore.isSidebarCollapsed"
            :class="[
              'flex items-center justify-center size-6 rounded-lg transition-all duration-300 relative z-10',
              websitesStore.isCategoryHidden(category.id)
                ? 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 opacity-60 hover:opacity-100'
                : 'text-slate-500 hover:text-primary dark:text-slate-400 dark:hover:text-primary opacity-0 group-hover:opacity-100'
            ]"
            :title="websitesStore.isCategoryHidden(category.id) ? '显示分类' : '隐藏分类'"
            @click.prevent.stop="websitesStore.toggleCategoryVisibility(category.id)"
          >
            <span class="material-symbols-outlined text-base">
              {{ websitesStore.isCategoryHidden(category.id) ? 'visibility_off' : 'visibility' }}
            </span>
          </button>
        </a>
      </div>
    </nav>

    <!-- 底部装饰条 -->
    <div v-if="!uiStore.isSidebarCollapsed" class="flex-shrink-0 px-3 pb-4">
      <div class="h-1 rounded-full bg-gradient-to-r from-primary/50 via-primary to-primary/50"></div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useWebsitesStore } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'

const websitesStore = useWebsitesStore()
const uiStore = useUIStore()

const activeCategory = ref<number | null>(null)

const scrollToCategory = (categoryId: number) => {
  activeCategory.value = categoryId
  const element = document.getElementById(`category-${categoryId}`)
  if (element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

onMounted(() => {
  uiStore.initUI()
})
</script>

