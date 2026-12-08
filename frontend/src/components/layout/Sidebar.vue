<template>
  <!-- 展开时的遮罩：点击收起 -->
  <div
    v-if="!uiStore.isSidebarCollapsed"
    class="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] transition-opacity"
    @click="uiStore.hideSidebar()"
  />

  <aside
    :class="[
      'fixed inset-y-0 left-0 z-40 w-72 transform transition-transform duration-300 ease-out',
      uiStore.isSidebarCollapsed ? '-translate-x-full pointer-events-none' : 'translate-x-0'
    ]"
  >
    <div class="flex h-full flex-col border-r border-white/10 bg-[#0a0f1c]/90 backdrop-blur-xl">
      <!-- 顶部：Logo + 收起按钮 -->
      <div class="flex h-16 flex-shrink-0 items-center justify-between px-4">
        <div class="flex items-center gap-2.5">
          <div class="brand-mark flex size-9 items-center justify-center rounded-xl">
            <span class="material-symbols-outlined text-xl">eco</span>
          </div>
          <div>
            <h1 class="text-sm font-bold text-white leading-tight">麦粽</h1>
            <p class="text-[11px] tracking-widest text-slate-400">MY · ZONE</p>
          </div>
        </div>

        <button
          class="flex size-9 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          title="收起侧边栏"
          @click="uiStore.hideSidebar()"
        >
          <span class="material-symbols-outlined text-lg">menu_open</span>
        </button>
      </div>

      <!-- 全景入口 -->
      <div class="px-3 pb-2">
        <button
          :class="[
            'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors',
            uiStore.focusedCategoryId === null
              ? 'bg-white/10 text-white font-semibold'
              : 'text-slate-300 hover:bg-white/5'
          ]"
          @click="handleOverview"
        >
          <span class="material-symbols-outlined text-lg">hub</span>
          <span class="flex-1 text-left">全部星团</span>
          <span class="text-xs text-slate-500 tabular-nums">{{ websitesStore.categories.length }}</span>
        </button>
      </div>

      <!-- 分类列表 -->
      <nav class="flex-1 space-y-1 overflow-y-auto px-3 pb-3">
        <div
          v-for="(category, index) in websitesStore.categories"
          :key="category.id"
          class="group relative"
        >
          <button
            :class="[
              'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors',
              uiStore.focusedCategoryId === category.id
                ? 'bg-white/10 text-white font-semibold'
                : 'text-slate-300 hover:bg-white/5'
            ]"
            @click="handleFocus(category.id)"
          >
            <span
              class="size-2.5 flex-shrink-0 rounded-full"
              :style="{ backgroundColor: accentColor(index), boxShadow: `0 0 10px ${accentColor(index)}` }"
            ></span>
            <span class="material-symbols-outlined flex-shrink-0 text-lg text-slate-400">
              {{ category.icon || 'folder' }}
            </span>
            <span
              :class="[
                'flex-1 truncate',
                websitesStore.isCategoryHidden(category.id) ? 'opacity-40' : ''
              ]"
            >
              {{ category.name }}
            </span>
            <span class="text-xs text-slate-500 tabular-nums">
              {{ countByCategory(category.id) }}
            </span>
          </button>

          <!-- 隐藏 / 显示该星团 -->
          <button
            :class="[
              'absolute right-9 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full transition-opacity',
              websitesStore.isCategoryHidden(category.id)
                ? 'text-slate-400 opacity-100 hover:bg-white/10'
                : 'text-slate-400 opacity-0 hover:bg-white/10 group-hover:opacity-100'
            ]"
            :title="websitesStore.isCategoryHidden(category.id) ? '显示星团' : '隐藏星团'"
            @click.stop="websitesStore.toggleCategoryVisibility(category.id)"
          >
            <span class="material-symbols-outlined text-base">
              {{ websitesStore.isCategoryHidden(category.id) ? 'visibility_off' : 'visibility' }}
            </span>
          </button>
        </div>
      </nav>

      <!-- 底部：添加分类 -->
      <div class="flex-shrink-0 border-t border-white/10 p-3">
        <button
          class="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/20"
          @click="handleAddCategory"
        >
          <span class="material-symbols-outlined text-lg">add</span>
          <span>添加分类</span>
        </button>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { useWebsitesStore } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'

const websitesStore = useWebsitesStore()
const uiStore = useUIStore()

// 与 GalaxyView 中的星团配色保持一致
const ACCENTS = ['#f59e0b', '#38bdf8', '#a78bfa', '#f472b6', '#34d399', '#fb7185', '#60a5fa', '#facc15']

const accentColor = (index: number) => ACCENTS[index % ACCENTS.length]

const countByCategory = (categoryId: number) =>
  websitesStore.websites.filter(site => site.category_id === categoryId).length

// 侧边栏是抽屉：选中后一律收起，把画面还给星团
const handleFocus = (categoryId: number) => {
  // 隐藏的星团先恢复显示，否则无法聚焦
  if (websitesStore.isCategoryHidden(categoryId)) {
    websitesStore.toggleCategoryVisibility(categoryId)
  }
  uiStore.focusCategory(categoryId)
  uiStore.hideSidebar()
}

const handleOverview = () => {
  uiStore.focusCategory(null)
  uiStore.hideSidebar()
}

const handleAddCategory = () => {
  uiStore.requestAddCategory()
  uiStore.hideSidebar()
}
</script>
