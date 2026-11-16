<template>
  <div class="relative group">
    <!-- Delete Button (Edit Mode) -->
    <button
      v-if="isEditMode"
      class="absolute -top-2 -right-2 z-20 flex items-center justify-center size-7 rounded-full bg-red-500 text-white hover:bg-red-600 transition-all shadow-md hover:scale-110"
      @click.prevent="handleDelete"
    >
      <span class="material-symbols-outlined text-base">close</span>
    </button>

    <!-- Card Container：便当小饭团 -->
    <component
      :is="isEditMode ? 'button' : 'button'"
      :class="[
        'bento-card bento-card-hover w-full flex flex-col items-center justify-between p-3.5 text-center relative',
        'min-h-[120px] sm:min-h-[130px]'
      ]"
      @click="handleClick"
      @contextmenu="handleContextMenu"
    >
      <!-- 连接状态点（非编辑模式且有状态时） -->
      <span
        v-if="!isEditMode && connectionStatus !== ConnectionStatus.UNTESTED"
        :class="['absolute top-2.5 right-2.5 z-10 size-2 rounded-full', statusDotClass]"
        :title="statusText"
      ></span>

      <!-- Icon Container -->
      <div class="relative flex size-14 items-center justify-center rounded-2xl transition-all duration-200 overflow-hidden bg-stone-100 dark:bg-zinc-800 group-hover:scale-105">
        <!-- Icon Image -->
        <img
          v-if="website.icon && !iconLoadError"
          :src="`/api/icons/${website.icon}`"
          :alt="website.name"
          class="relative z-10 size-8 object-contain transition-transform duration-200 group-hover:scale-110"
          @error="iconLoadError = true"
        />
        <!-- Fallback：站名首字占位 -->
        <span v-else class="relative z-10 text-xl font-bold text-primary-600 dark:text-primary-400 select-none" :title="website.name">
          {{ fallbackChar }}
        </span>
      </div>

      <!-- Website Name -->
      <p class="relative z-10 mt-2.5 flex-1 font-semibold text-stone-800 dark:text-zinc-100 line-clamp-2 text-sm leading-snug break-words px-1">
        {{ website.name }}
      </p>

      <!-- Edit Mode Overlay -->
      <div
        v-if="isEditMode"
        class="absolute inset-0 z-10 flex items-center justify-center rounded-[19px] bg-white/60 dark:bg-zinc-900/60 backdrop-blur-[2px] transition-all duration-200"
      >
        <div class="flex flex-col items-center gap-1.5">
          <span class="material-symbols-outlined text-3xl text-primary transition-transform duration-200 group-hover:scale-125">edit</span>
          <span class="text-xs font-medium text-primary">编辑</span>
        </div>
      </div>
    </component>

    <!-- Context Menu -->
    <ContextMenu
      :visible="contextMenuVisible"
      :position="contextMenuPosition"
      :items="contextMenuItems"
      @close="closeContextMenu"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useWebsitesStore } from '@/stores/websites'
import type { Website } from '@/types'
import { ConnectionStatus } from '@/types'
import ContextMenu, { type ContextMenuItem } from '@/components/common/ContextMenu.vue'

const props = defineProps<{
  website: Website
  isEditMode?: boolean
}>()

const emit = defineEmits<{
  edit: [website: Website]
  delete: [websiteId: number]
}>()

const websitesStore = useWebsitesStore()
const iconLoadError = ref(false)

// 图标缺失时的首字占位
const fallbackChar = computed(() =>
  (props.website.name?.trim() || '?').charAt(0).toUpperCase()
)

// 右键菜单相关
const contextMenuVisible = ref(false)
const contextMenuPosition = ref({ x: 0, y: 0 })

const contextMenuItems = computed<ContextMenuItem[]>(() => {
  const items: ContextMenuItem[] = []

  // 打开备用链接
  if (props.website.back_url) {
    items.push({
      label: '打开备用链接',
      icon: 'link',
      action: () => window.open(props.website.back_url, '_blank'),
      disabled: false
    })
  }

  // 编辑标签
  items.push({
    label: '编辑标签',
    icon: 'edit',
    action: handleEdit,
    disabled: false
  })

  // 删除标签
  items.push({
    label: '删除标签',
    icon: 'delete',
    action: handleDelete,
    disabled: false,
    danger: true
  })

  return items
})

const handleContextMenu = (e: MouseEvent) => {
  e.preventDefault()
  contextMenuPosition.value = { x: e.clientX, y: e.clientY }
  contextMenuVisible.value = true
}

const closeContextMenu = () => {
  contextMenuVisible.value = false
}

const handleEdit = () => {
  emit('edit', props.website)
}

const handleDelete = () => {
  emit('delete', props.website.id)
}

// 智能跳转：使用优先 URL
const handleClick = () => {
  if (props.isEditMode) {
    handleEdit()
  } else {
    const url = websitesStore.getPreferredUrl(props.website)
    window.open(url, '_blank')
  }
}

// 获取连接状态
const connectionStatus = computed(() => {
  return props.website.connectionStatus?.urlStatus || ConnectionStatus.UNTESTED
})

// 状态点颜色
const statusDotClass = computed(() => {
  switch (connectionStatus.value) {
    case ConnectionStatus.AVAILABLE:
      return 'bg-green-500'
    case ConnectionStatus.BACKUP_AVAILABLE:
      return 'bg-amber-500'
    case ConnectionStatus.UNAVAILABLE:
      return 'bg-red-500'
    case ConnectionStatus.CHECKING:
      return 'bg-blue-400 animate-pulse'
    default:
      return ''
  }
})

// 状态文字说明
const statusText = computed(() => {
  switch (connectionStatus.value) {
    case ConnectionStatus.AVAILABLE:
      return '主链接可用'
    case ConnectionStatus.BACKUP_AVAILABLE:
      return '备用链接可用'
    case ConnectionStatus.UNAVAILABLE:
      return '链接不可用'
    case ConnectionStatus.CHECKING:
      return '检测中'
    default:
      return ''
  }
})
</script>
