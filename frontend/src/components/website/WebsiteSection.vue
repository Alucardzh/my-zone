<template>
  <section
    :id="`category-${category.id}`"
    :class="[
      `cat-accent-${(categoryIndex % 8) + 1}`,
      'bento-tray p-4 sm:p-5 transition-all duration-300',
      isCollapsed ? 'mb-3' : 'mb-5 sm:mb-6'
    ]"
  >
    <!-- Section Header -->
    <div
      class="flex items-center justify-between gap-3 cursor-pointer select-none"
      @click="toggleCollapse"
    >
      <div class="flex items-center gap-3 flex-1 min-w-0">
        <!-- Drag Handle (Edit Mode) -->
        <span
          v-if="isDraggable"
          :class="[
            'category-drag-handle cursor-move material-symbols-outlined flex-shrink-0 text-stone-400 dark:text-zinc-600 hover:text-stone-600 dark:hover:text-zinc-300 transition-colors',
            uiStore.cardDisplayMode === 'mini' ? 'text-base' : 'text-lg'
          ]"
          title="拖动排序"
          @click.stop
        >
          drag_indicator
        </span>

        <!-- Category Icon：便当格的彩色标签 -->
        <div class="relative flex-shrink-0" @click.stop>
          <button
            v-if="uiStore.isEditMode"
            :class="[
              'cat-chip flex items-center justify-center rounded-2xl hover:scale-105 transition-all duration-200',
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
              'cat-chip flex items-center justify-center rounded-2xl',
              uiStore.cardDisplayMode === 'mini' ? 'size-9' : 'size-11'
            ]"
          >
            <span :class="[
              'material-symbols-outlined',
              uiStore.cardDisplayMode === 'mini' ? 'text-xl' : 'text-2xl'
            ]">{{ category.icon || 'bookmark' }}</span>
          </div>

          <!-- Edit Mode Indicator -->
          <div
            v-if="uiStore.isEditMode"
            class="absolute -top-1 -right-1 size-3 rounded-full bg-wheat-400 ring-2 ring-white dark:ring-zinc-900"
          ></div>
        </div>

        <!-- Category Name -->
        <h3 :class="[
          'font-bold text-stone-900 dark:text-zinc-50 truncate',
          uiStore.cardDisplayMode === 'mini' ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
        ]">
          {{ category.name }}
        </h3>

        <!-- Website Count Badge -->
        <span :class="[
          'cat-chip flex-shrink-0 items-center px-2.5 py-0.5 text-xs font-semibold tabular-nums',
          uiStore.cardDisplayMode === 'mini' ? 'hidden sm:inline-flex' : 'inline-flex'
        ]">
          {{ websites.length }}
        </span>

        <!-- Delete Category Button (Edit Mode) -->
        <button
          v-if="uiStore.isEditMode"
          :class="[
            'flex-shrink-0 flex items-center justify-center rounded-full bg-red-100/90 dark:bg-red-900/30 text-red-500 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 transition-all duration-200 hover:scale-110',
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
      <span
        class="material-symbols-outlined flex-shrink-0 text-stone-400 dark:text-zinc-500 transition-transform duration-300"
        :class="[isCollapsed ? 'rotate-0' : 'rotate-180']"
      >
        expand_more
      </span>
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
          uiStore.cardDisplayMode === 'mini' ? 'gap-2.5 mt-4' : 'gap-3.5 mt-4'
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
              'group flex aspect-square flex-col items-center justify-center rounded-2xl border-2 border-dashed transition-all duration-200 bg-transparent',
              uiStore.cardDisplayMode === 'mini'
                ? 'p-1.5 border-stone-300/70 dark:border-zinc-700 hover:border-primary/60'
                : 'p-4 border-stone-300/70 dark:border-zinc-700 hover:border-primary/60 hover:scale-[1.03]'
            ]"
            @click="handleAddWebsite"
          >
            <span :class="[
              'material-symbols-outlined transition-all duration-200',
              uiStore.cardDisplayMode === 'mini'
                ? 'text-2xl text-stone-400 dark:text-zinc-600 group-hover:text-primary'
                : 'text-4xl text-stone-400 dark:text-zinc-600 group-hover:text-primary group-hover:scale-110'
            ]">
              add
            </span>
            <p v-if="uiStore.cardDisplayMode !== 'mini'" class="mt-2 text-sm font-medium text-stone-500 dark:text-zinc-500 group-hover:text-primary transition-colors duration-200">
              添加网站
            </p>
          </button>
        </template>
      </draggable>
    </Transition>

    <!-- Empty State -->
    <div
      v-if="!isCollapsed && websites.length === 0"
      class="mt-4 flex flex-col items-center justify-center py-10 sm:py-12 rounded-2xl border border-dashed border-stone-300/70 dark:border-zinc-700"
    >
      <span class="material-symbols-outlined text-4xl sm:text-5xl text-stone-300 dark:text-zinc-700">
        folder_open
      </span>
      <p class="mt-3 text-sm font-medium text-stone-500 dark:text-zinc-500">
        该分类下暂无网站
      </p>
      <p v-if="uiStore.isEditMode" class="mt-1 text-xs text-stone-400 dark:text-zinc-600">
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
          class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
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
            <div class="bento-card rounded-3xl max-w-2xl w-full p-6">
              <div class="flex items-center justify-between mb-6">
                <h3 class="text-xl font-bold text-stone-900 dark:text-zinc-50">
                  修改分类图标
                </h3>
                <button
                  type="button"
                  class="flex items-center justify-center size-8 rounded-full bg-stone-100 dark:bg-zinc-800 text-stone-500 hover:text-stone-800 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-200 dark:hover:bg-zinc-700 transition-all duration-200"
                  @click="showIconPicker = false"
                >
                  <span class="material-symbols-outlined text-xl">close</span>
                </button>
              </div>

              <div class="mb-6">
                <div class="flex items-center gap-3 mb-4 px-1">
                  <span class="material-symbols-outlined text-2xl text-primary">{{ selectedIcon || 'bookmark' }}</span>
                  <span class="text-sm text-stone-600 dark:text-zinc-400">{{ category.name }}</span>
                </div>
              </div>

              <IconPicker v-model="selectedIcon" />

              <div class="flex gap-3 mt-6">
                <button
                  type="button"
                  class="btn-secondary flex-1 px-4 py-2.5 font-medium"
                  @click="showIconPicker = false"
                >
                  取消
                </button>
                <button
                  type="button"
                  class="btn-primary flex-1 px-4 py-2.5 font-medium"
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

// 分类在全部分类中的序号，决定便当格的专属配色
const categoryIndex = computed(() =>
  websitesStore.categories.findIndex(cat => cat.id === props.category.id)
)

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
