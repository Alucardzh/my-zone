<template>
  <section :id="`category-${category.id}`" :class="[
    'transition-all duration-300',
    isCollapsed ? 'mb-3 sm:mb-4' : 'mb-8 sm:mb-10'
  ]">
    <!-- Section Header -->
    <div
      class="glass-card rounded-2xl px-4 sm:px-6 py-4 mb-4 border border-slate-200/50 dark:border-slate-700/50 cursor-pointer hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors duration-200"
      @click="toggleCollapse"
    >
      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-3 flex-1 min-w-0">
          <!-- Drag Handle (Edit Mode) -->
          <span
            v-if="isDraggable"
            :class="[
              'category-drag-handle cursor-move material-symbols-outlined flex-shrink-0 text-slate-400 dark:text-slate-600 hover:text-primary dark:hover:text-primary transition-colors',
              uiStore.cardDisplayMode === 'mini' ? 'text-lg' : 'text-xl'
            ]"
            title="拖动排序"
            @click.stop
          >
            drag_indicator
          </span>

          <!-- Category Icon Container -->
          <div class="relative group" @click.stop>
            <button
              v-if="uiStore.isEditMode"
              :class="[
                'flex items-center justify-center rounded-xl bg-gradient-to-br from-primary/20 to-primary/10 dark:from-primary/30 dark:to-primary/20 text-primary hover:from-primary/30 hover:to-primary/20 dark:hover:from-primary/40 dark:hover:to-primary/30 transition-all duration-300 shadow-sm hover:shadow-md',
                uiStore.cardDisplayMode === 'mini' ? 'size-9' : 'size-11'
              ]"
              :title="`修改 ${category.name} 图标`"
              @click="showIconPicker = true"
            >
              <span :class="[
                'material-symbols-outlined',
                uiStore.cardDisplayMode === 'mini' ? 'text-xl' : 'text-2xl'
              ]">{{ category.icon || 'bookmark' }}</span>
            </button>
            <div
              v-else
              :class="[
                'flex items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-primary/5 dark:from-primary/25 dark:to-primary/10 text-primary shadow-sm',
                uiStore.cardDisplayMode === 'mini' ? 'size-9' : 'size-11'
              ]"
            >
              <span :class="[
                'material-symbols-outlined',
                uiStore.cardDisplayMode === 'mini' ? 'text-xl' : 'text-2xl'
              ]">{{ category.icon || 'bookmark' }}</span>
            </div>

            <!-- Edit Mode Indicator -->
            <div v-if="uiStore.isEditMode" class="absolute -top-1 -right-1 size-3 rounded-full bg-primary shadow-sm"></div>
          </div>

          <!-- Category Name -->
          <h3 :class="[
            'font-bold bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 bg-clip-text text-transparent truncate',
            uiStore.cardDisplayMode === 'mini' ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'
          ]">
            {{ category.name }}
          </h3>

          <!-- Website Count Badge -->
          <div :class="[
            'flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50',
            uiStore.cardDisplayMode === 'mini' ? 'hidden sm:block' : ''
          ]">
            {{ websites.length }}
          </div>

          <!-- Delete Category Button (Edit Mode) -->
          <button
            v-if="uiStore.isEditMode"
            :class="[
              'flex-shrink-0 flex items-center justify-center rounded-full bg-red-100/80 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 transition-all duration-300 hover:scale-110',
              uiStore.cardDisplayMode === 'mini' ? 'size-6' : 'size-7'
            ]"
            :title="`删除 ${category.name} 分类`"
            @click.stop="handleDeleteCategory"
          >
            <span :class="[
              'material-symbols-outlined',
              uiStore.cardDisplayMode === 'mini' ? 'text-base' : 'text-lg'
            ]">delete</span>
          </button>
        </div>

        <!-- Collapse/Expand Indicator -->
        <div
          :class="[
            'flex-shrink-0 flex items-center justify-center rounded-xl bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 transition-all duration-300',
            uiStore.cardDisplayMode === 'mini' ? 'size-8' : 'size-9'
          ]"
        >
          <span :class="[
            'material-symbols-outlined transition-transform duration-300',
            isCollapsed ? 'rotate-0' : 'rotate-180',
            uiStore.cardDisplayMode === 'mini' ? 'text-lg' : 'text-xl'
          ]">
            expand_more
          </span>
        </div>
      </div>
    </div>

    <!-- Website Grid -->
    <Transition
      enter-active-class="transition-all duration-300 ease-out"
      enter-from-class="opacity-0 max-h-0"
      enter-to-class="opacity-100 max-h-[2000px]"
      leave-active-class="transition-all duration-300 ease-in"
      leave-from-class="opacity-100 max-h-[2000px]"
      leave-to-class="opacity-0 max-h-0"
    >
      <draggable
        v-show="!isCollapsed"
        v-model="sortableWebsites"
        :disabled="!isDraggable"
        item-key="id"
        :class="[
          'grid',
          uiStore.cardDisplayMode === 'mini' ? 'gap-2.5' : 'gap-4'
        ]"
        :style="uiStore.cardDisplayMode === 'mini'
          ? 'grid-template-columns: repeat(auto-fill, minmax(min(80px, 100%), 1fr));'
          : 'grid-template-columns: repeat(auto-fill, minmax(min(120px, 100%), 1fr));'"
        :animation="200"
        group="websites"
        @change="onWebsiteDragEnd"
      >
        <template #item="{ element: website }">
          <component
            :is="uiStore.cardDisplayMode === 'card' ? WebsiteCard : MiniWebsiteCard"
            :website="website"
            :is-edit-mode="uiStore.isEditMode"
            :is-aggregate-mode="false"
            @edit="handleEditWebsite"
            @delete="handleDeleteWebsite"
          />
        </template>
        <template #footer>
          <!-- Add Website Button (Edit Mode) -->
          <button
            v-if="uiStore.isEditMode"
            :class="[
              'group flex aspect-square flex-col items-center justify-center rounded-xl glass-card border-2 border-dashed transition-all duration-300 relative overflow-hidden',
              uiStore.cardDisplayMode === 'mini'
                ? 'p-1.5 border-slate-300/60 dark:border-slate-700/60 hover:border-primary/60 hover:shadow-lg hover:shadow-primary/20'
                : 'p-4 border-slate-300/60 dark:border-slate-700/60 hover:border-primary/60 hover:scale-105 hover:shadow-lg hover:shadow-primary/20'
            ]"
            @click="handleAddWebsite"
          >
            <!-- Background Gradient on Hover -->
            <div class="absolute inset-0 bg-gradient-to-br from-primary/5 to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-xl"></div>

            <span :class="[
              'material-symbols-outlined relative z-10 transition-all duration-300',
              uiStore.cardDisplayMode === 'mini' ? 'text-2xl text-slate-400 dark:text-slate-600 group-hover:text-primary' : 'text-4xl text-slate-400 dark:text-slate-600 group-hover:text-primary group-hover:scale-110'
            ]">
              add
            </span>
            <p v-if="uiStore.cardDisplayMode !== 'mini'" class="mt-2 text-sm font-medium text-slate-500 dark:text-slate-500 group-hover:text-primary relative z-10 transition-colors duration-300">
              添加网站
            </p>
          </button>
        </template>
      </draggable>
    </Transition>

    <!-- Empty State -->
    <div
      v-if="!isCollapsed && websites.length === 0"
      class="glass-card rounded-2xl mt-4 flex flex-col items-center justify-center py-12 sm:py-16 border border-dashed border-slate-300/60 dark:border-slate-700/60"
    >
      <div class="relative">
        <div class="absolute inset-0 bg-primary/10 dark:bg-primary/20 rounded-full blur-2xl"></div>
        <span class="material-symbols-outlined relative text-5xl sm:text-6xl text-slate-400 dark:text-slate-600">
          folder_open
        </span>
      </div>
      <p class="mt-3 text-sm font-medium text-slate-500 dark:text-slate-500">
        该分类下暂无网站
      </p>
      <p v-if="uiStore.isEditMode" class="mt-1 text-xs text-slate-400 dark:text-slate-600">
        点击上方 "+" 按钮添加网站
      </p>
    </div>

    <!-- Icon Picker Dialog -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition ease-out duration-200"
        enter-from-class="opacity-0"
        enter-to-class="opacity-100"
        leave-active-class="transition ease-in duration-150"
        leave-from-class="opacity-100"
        leave-to-class="opacity-0"
      >
        <div
          v-if="showIconPicker"
          class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4"
          @click.self="showIconPicker = false"
        >
          <Transition
            enter-active-class="transition ease-out duration-200"
            enter-from-class="opacity-0 scale-95 translate-y-2"
            enter-to-class="opacity-100 scale-100 translate-y-0"
            leave-active-class="transition ease-in duration-150"
            leave-from-class="opacity-100 scale-100 translate-y-0"
            leave-to-class="opacity-0 scale-95 translate-y-2"
          >
            <div class="glass-card rounded-2xl shadow-2xl max-w-2xl w-full p-6 border border-slate-200/50 dark:border-slate-700/50">
              <div class="flex items-center justify-between mb-6">
                <h3 class="text-xl font-bold bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 bg-clip-text text-transparent">
                  修改分类图标
                </h3>
                <button
                  type="button"
                  class="flex items-center justify-center size-8 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 transition-all duration-200"
                  @click="showIconPicker = false"
                >
                  <span class="material-symbols-outlined text-xl">close</span>
                </button>
              </div>

              <div class="mb-6">
                <div class="flex items-center gap-3 mb-4 px-1">
                  <span class="material-symbols-outlined text-2xl text-primary">{{ selectedIcon || 'bookmark' }}</span>
                  <span class="text-sm text-slate-600 dark:text-slate-400">{{ category.name }}</span>
                </div>
              </div>

              <IconPicker v-model="selectedIcon" />

              <div class="flex gap-3 mt-6">
                <button
                  type="button"
                  class="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all duration-200 font-medium"
                  @click="showIconPicker = false"
                >
                  取消
                </button>
                <button
                  type="button"
                  class="flex-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-primary to-primary/90 text-white hover:from-primary/90 hover:to-primary shadow-lg shadow-primary/30 transition-all duration-200 font-medium"
                  @click="handleUpdateIcon"
                >
                  保存
                </button>
              </div>
            </div>
          </Transition>
        </div>
      </Transition>
    </Teleport>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import draggable from 'vuedraggable'
import { useWebsitesStore } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import WebsiteCard from './WebsiteCard.vue'
import MiniWebsiteCard from './MiniWebsiteCard.vue'
import IconPicker from '@/components/common/IconPicker.vue'
import type { Category, Website } from '@/types'

const props = defineProps<{
  category: Category
  websites: Website[]
  isDraggable?: boolean
}>()

const emit = defineEmits<{
  addWebsite: [categoryId: number]
  editWebsite: [website: Website]
  updateWebsites: [categoryId: number, websites: Website[]]
}>()

const websitesStore = useWebsitesStore()
const uiStore = useUIStore()
const toastStore = useToastStore()

// 图标选择器相关
const showIconPicker = ref(false)
const selectedIcon = ref(props.category.icon || 'bookmark')

const isCollapsed = computed(() => 
  websitesStore.isCategoryCollapsed(props.category.id)
)

const toggleCollapse = () => {
  websitesStore.toggleCategory(props.category.id)
}

// 拖拽排序相关
const sortableWebsites = computed({
  get() {
    return props.websites
  },
  set(value: Website[]) {
    // vuedraggable更新时立即通知父组件
    emit('updateWebsites', props.category.id, value)
  }
})

const onWebsiteDragEnd = () => {
  // 拖拽结束回调（v-model的set会自动触发）
}

const handleDeleteCategory = async () => {
  const confirmed = await toastStore.confirm({
    title: '删除分类',
    message: `确定要删除 "${props.category.name}" 分类吗？这将删除该分类下的所有网站。`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'error'
  })
  
  if (confirmed) {
    try {
      await websitesStore.deleteCategory(props.category.id)
      toastStore.success('分类删除成功')
    } catch (error) {
      toastStore.error('删除分类失败', (error as Error).message)
    }
  }
}

const handleAddWebsite = () => {
  emit('addWebsite', props.category.id)
}

const handleEditWebsite = (website: Website) => {
  emit('editWebsite', website)
}

const handleDeleteWebsite = async (websiteId: number) => {
  const confirmed = await toastStore.confirm({
    title: '删除网站',
    message: '确定要删除这个网站吗？',
    confirmText: '删除',
    cancelText: '取消',
    type: 'error'
  })
  
  if (confirmed) {
    try {
      await websitesStore.deleteWebsite(websiteId)
      toastStore.success('网站删除成功')
    } catch (error) {
      toastStore.error('删除网站失败', (error as Error).message)
    }
  }
}

// 更新分类图标
const handleUpdateIcon = async () => {
  if (!selectedIcon.value) {
    toastStore.error('请选择一个图标')
    return
  }

  try {
    await websitesStore.updateCategory(props.category.id, {
      icon: selectedIcon.value
    })
    showIconPicker.value = false
    toastStore.success('分类图标更新成功')
  } catch (error) {
    toastStore.error('更新分类图标失败', (error as Error).message)
  }
}
</script>

