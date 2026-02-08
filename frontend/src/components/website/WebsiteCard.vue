<template>
  <div class="relative group">
    <!-- Delete Button (Edit Mode) -->
    <button
      v-if="isEditMode"
      class="absolute -top-2.5 -right-2.5 z-20 flex items-center justify-center size-7 rounded-full bg-gradient-to-br from-red-500 to-rose-600 text-white hover:from-red-600 hover:to-rose-700 transition-all shadow-lg hover:shadow-xl hover:scale-110"
      @click.prevent="handleDelete"
    >
      <span class="material-symbols-outlined text-base">close</span>
    </button>

    <!-- Card Container -->
    <component
      :is="isEditMode ? 'button' : 'button'"
      :class="[
        'w-full flex flex-col items-center justify-between rounded-2xl p-3.5 text-center transition-all duration-300 relative overflow-hidden',
        'glass-card glass-card-hover',
        // 基础边框
        'border-2',
        isEditMode
          ? 'border-slate-200/50 dark:border-slate-700/50'
          : getStatusBorderClass(),
        'min-h-[120px] sm:min-h-[130px]'
      ]"
      @click="handleClick"
      @contextmenu="handleContextMenu"
    >
      <!-- Background Gradient Overlay -->
      <div class="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-primary/5 dark:from-primary/10 dark:to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

      <!-- Shimmer Effect on Hover -->
      <div class="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-in-out">
        <div class="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent dark:via-white/10 skew-x-12"></div>
      </div>

      <!-- Icon Container -->
      <div :class="[
        'relative flex size-14 items-center justify-center rounded-2xl transition-all duration-300 overflow-hidden shadow-md',
        'bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900',
        'border border-slate-200/50 dark:border-slate-700/50',
        'group-hover:shadow-lg group-hover:scale-110 group-hover:-translate-y-1',
        'group-hover:from-primary/20 group-hover:to-primary/30 group-hover:border-primary/30'
      ]">
        <!-- Icon Glow Effect -->
        <div class="absolute inset-0 bg-gradient-to-br from-primary/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

        <!-- Icon Image -->
        <img
          v-if="website.icon && !iconLoadError"
          :src="`/api/icons/${website.icon}`"
          :alt="website.name"
          class="relative z-10 size-8 object-contain transition-transform duration-300 group-hover:scale-110"
          @error="iconLoadError = true"
        />
        <!-- Fallback Icon -->
        <span v-else class="material-symbols-outlined text-3xl relative z-10 text-slate-500 dark:text-slate-400 group-hover:text-primary transition-colors duration-300">
          link
        </span>
      </div>

      <!-- Website Name -->
      <p class="relative z-10 mt-2 flex-1 font-semibold text-slate-800 dark:text-slate-100 line-clamp-2 text-sm leading-snug break-words px-2 transition-colors duration-300">
        {{ website.name }}
      </p>

      <!-- Connection Status Indicator (保留原有位置作为备用) -->
      <div v-if="!isEditMode && false" class="relative z-10 absolute bottom-3 left-1/2 -translate-x-1/2 transition-transform duration-300 group-hover:scale-110">
        <ConnectionStatusIndicator :status="connectionStatus" />
      </div>

      <!-- Edit Mode Overlay -->
      <div v-if="isEditMode" class="absolute inset-0 z-10 flex items-center justify-center bg-primary/5 dark:bg-primary/10 rounded-2xl transition-all duration-300 group-hover:bg-primary/10 dark:group-hover:bg-primary/20 backdrop-blur-[2px]">
        <div class="flex flex-col items-center gap-2">
          <span class="material-symbols-outlined text-3xl text-primary transition-transform duration-300 group-hover:scale-125">edit</span>
          <span class="text-xs font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity duration-300">编辑</span>
        </div>
      </div>

      <!-- Hover Border Glow (仅在非编辑模式且无状态边框时显示) -->
      <div v-if="!isEditMode && connectionStatus === ConnectionStatus.UNTESTED" class="absolute inset-0 rounded-2xl border-2 border-transparent group-hover:border-primary/30 transition-all duration-300 pointer-events-none"></div>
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
import ConnectionStatusIndicator from '@/components/common/ConnectionStatusIndicator.vue'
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

// 根据连接状态获取边框样式
const getStatusBorderClass = () => {
  if (props.isEditMode) return ''

  switch (connectionStatus.value) {
    case ConnectionStatus.AVAILABLE:
      // 主链接可用 - 绿色边框
      return 'border-green-500/70 dark:border-green-400/70 shadow-[0_0_12px_rgba(34,197,94,0.3)] dark:shadow-[0_0_12px_rgba(74,222,128,0.2)]'
    case ConnectionStatus.BACKUP_AVAILABLE:
      // 备用链接可用 - 黄色边框
      return 'border-amber-500/70 dark:border-amber-400/70 shadow-[0_0_12px_rgba(245,158,11,0.3)] dark:shadow-[0_0_12px_rgba(251,191,36,0.2)]'
    case ConnectionStatus.UNAVAILABLE:
      // 不可用 - 红色边框
      return 'border-red-500/70 dark:border-red-400/70 shadow-[0_0_12px_rgba(239,68,68,0.3)] dark:shadow-[0_0_12px_rgba(248,113,113,0.2)]'
    case ConnectionStatus.CHECKING:
      // 检测中 - 蓝色边框
      return 'border-blue-500/70 dark:border-blue-400/70 shadow-[0_0_12px_rgba(59,130,246,0.3)] dark:shadow-[0_0_12px_rgba(96,165,250,0.2)]'
    case ConnectionStatus.UNTESTED:
    default:
      // 未测试 - 默认灰色边框
      return 'border-slate-200/50 dark:border-slate-700/50'
  }
}
</script>
