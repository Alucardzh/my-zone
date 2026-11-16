<template>
  <aside
    :class="[
      'sticky top-0 h-screen flex-shrink-0 flex flex-col border-r border-stone-200/80 dark:border-zinc-800 transition-all duration-300',
      'bg-surface-light/70 dark:bg-surface-dark/50 backdrop-blur-sm',
      uiStore.isSidebarCollapsed ? 'w-[72px] px-3' : 'w-64 px-4'
    ]"
  >
    <!-- Logo 和折叠按钮 - 固定在顶部 -->
    <div :class="['flex items-center gap-3 h-16 flex-shrink-0', uiStore.isSidebarCollapsed ? 'justify-center' : '']">
      <div class="brand-mark flex items-center justify-center size-9 flex-shrink-0">
        <span class="material-symbols-outlined text-xl">eco</span>
      </div>
      <div v-if="!uiStore.isSidebarCollapsed" class="flex-1 min-w-0">
        <h1 class="text-base font-bold text-stone-900 dark:text-zinc-50 leading-tight">麦粽</h1>
        <p class="text-[11px] text-stone-400 dark:text-zinc-500 tracking-widest">MY · ZONE</p>
      </div>

      <!-- 折叠/展开按钮 -->
      <button
        :class="[
          'flex items-center justify-center rounded-full transition-all duration-300 touch-target',
          uiStore.isSidebarCollapsed
            ? 'hidden'
            : 'size-9 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-stone-200/70 dark:hover:bg-zinc-800'
        ]"
        @click="uiStore.toggleSidebar()"
        title="收起侧边栏"
      >
        <span class="material-symbols-outlined text-lg">menu</span>
      </button>
    </div>

    <!-- 展开态的收起按钮位（收起时用底部按钮） -->
    <button
      v-if="uiStore.isSidebarCollapsed"
      class="mx-auto mb-2 flex items-center justify-center size-10 rounded-full text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-stone-200/70 dark:hover:bg-zinc-800 transition-all touch-target"
      @click="uiStore.toggleSidebar()"
      title="展开侧边栏"
    >
      <span class="material-symbols-outlined text-xl">menu_open</span>
    </button>

    <!-- Navigation - 可滚动区域，每个分类一个便当色点 -->
    <nav :class="['space-y-1 flex-1 overflow-y-auto pb-2', uiStore.isSidebarCollapsed ? 'pt-1' : 'py-2']">
      <div
        v-for="(category, index) in websitesStore.categories"
        :key="category.id"
        class="group relative"
      >
        <a
          :href="`#category-${category.id}`"
          :class="[
            `cat-accent-${(index % 8) + 1}`,
            'flex items-center rounded-full transition-all duration-200',
            uiStore.isSidebarCollapsed ? 'justify-center mx-auto size-11' : 'gap-2.5 px-3 py-2.5',
            activeCategory === category.id
              ? 'cat-chip font-semibold shadow-sm'
              : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-200/60 dark:hover:bg-zinc-800/70'
          ]"
          :title="uiStore.isSidebarCollapsed ? category.name : ''"
          @click.prevent="scrollToCategory(category.id)"
        >
          <!-- 分类色点（便当格子的颜色标记） -->
          <span
            v-if="!uiStore.isSidebarCollapsed"
            class="cat-dot size-2.5 rounded-full flex-shrink-0"
            :class="{ 'opacity-30': websitesStore.isCategoryHidden(category.id) }"
          ></span>

          <span
            class="material-symbols-outlined flex-shrink-0"
            :class="[
              uiStore.isSidebarCollapsed ? 'text-xl' : 'text-lg',
              activeCategory === category.id ? '' : 'text-stone-400 dark:text-zinc-500 group-hover:text-stone-600 dark:group-hover:text-zinc-300'
            ]"
          >
            {{ category.icon || 'folder' }}
          </span>

          <span v-if="!uiStore.isSidebarCollapsed" class="flex-1 text-sm truncate">
            {{ category.name }}
          </span>

          <!-- Eye Icon Toggle (visible when not collapsed) -->
          <button
            v-if="!uiStore.isSidebarCollapsed"
            :class="[
              'flex items-center justify-center size-6 rounded-full transition-all duration-200',
              websitesStore.isCategoryHidden(category.id)
                ? 'text-stone-400 hover:text-stone-600 dark:text-zinc-500 dark:hover:text-zinc-300 opacity-60 hover:opacity-100'
                : 'text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 opacity-0 group-hover:opacity-100'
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

    <!-- 底部：麦穗装饰点 -->
    <div v-if="!uiStore.isSidebarCollapsed" class="flex-shrink-0 flex items-center gap-1.5 px-3 pb-5">
      <span class="size-1.5 rounded-full bg-wheat-300 dark:bg-wheat-500/60"></span>
      <span class="size-1.5 rounded-full bg-wheat-400/80 dark:bg-wheat-500/40"></span>
      <span class="size-1.5 rounded-full bg-wheat-400/50 dark:bg-wheat-500/25"></span>
      <span class="ml-auto text-[11px] text-stone-300 dark:text-zinc-600">我的地盘我做主</span>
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
