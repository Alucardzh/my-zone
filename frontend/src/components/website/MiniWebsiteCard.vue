<template>
  <div
    ref="cardRef"
    class="relative group"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
  >
    <!-- Delete Button (Edit Mode) -->
    <button
      v-if="isEditMode"
      class="absolute -top-1 -right-1 z-20 flex items-center justify-center size-4 rounded-full bg-gradient-to-br from-red-500 to-rose-600 text-white hover:from-red-600 hover:to-rose-700 transition-all shadow-lg hover:shadow-xl hover:scale-125"
      @click.prevent="handleDelete"
    >
      <span class="material-symbols-outlined text-[10px]">close</span>
    </button>

    <!-- Card Container -->
    <component
      :is="isEditMode ? 'button' : 'button'"
      :class="[
        'w-full flex aspect-square flex-col items-center justify-center rounded-xl text-center transition-all duration-300 relative overflow-hidden',
        // 聚合模式使用透明背景，其他模式使用毛玻璃
        isAggregateMode
          ? 'bg-transparent p-1.5'
          : 'glass-card p-1.5 glass-card-hover',
        // 边框设置
        'border-2',
        isEditMode
          ? 'border-slate-200/50 dark:border-slate-700/50'
          : getStatusBorderClass()
      ]"
      @click="handleClick"
      @contextmenu="handleContextMenu"
    >
      <!-- Background Gradient Overlay (非聚合模式) -->
      <div v-if="!isAggregateMode" class="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-primary/5 dark:from-primary/10 dark:to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-xl"></div>

      <!-- Shimmer Effect (非聚合模式) -->
      <div v-if="!isAggregateMode" class="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-in-out rounded-xl">
        <div class="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent dark:via-white/10 skew-x-12"></div>
      </div>

      <!-- Icon Container -->
      <div :class="[
        'relative flex items-center justify-center rounded-xl transition-all duration-300 overflow-hidden shadow-sm',
        'bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900',
        'border border-slate-200/50 dark:border-slate-700/50',
        isAggregateMode ? 'size-7' : 'size-7',
        'group-hover:shadow-md group-hover:scale-110',
        'group-hover:from-primary/20 group-hover:to-primary/30 group-hover:border-primary/30'
      ]">
        <!-- Icon Glow -->
        <div class="absolute inset-0 bg-gradient-to-br from-primary/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-xl"></div>

        <!-- Icon Image -->
        <img
          v-if="website.icon && !iconLoadError"
          :src="`/api/icons/${website.icon}`"
          :alt="website.name"
          class="relative z-10 size-4 object-contain transition-transform duration-300 group-hover:scale-110"
          @error="iconLoadError = true"
        />
        <!-- Fallback Icon -->
        <span v-else class="material-symbols-outlined relative z-10 text-base text-slate-500 dark:text-slate-400 group-hover:text-primary transition-colors duration-300">
          link
        </span>
      </div>

      <!-- Edit Mode Overlay -->
      <div v-if="isEditMode" class="absolute inset-0 z-10 flex items-center justify-center bg-primary/5 dark:bg-primary/10 rounded-xl transition-all duration-300 group-hover:bg-primary/10 dark:group-hover:bg-primary/20 backdrop-blur-[2px]">
        <span class="material-symbols-outlined text-lg text-primary transition-transform duration-300 group-hover:scale-125">edit</span>
      </div>

      <!-- Hover Border Glow (仅在非编辑模式且无状态边框时显示) -->
      <div v-if="!isEditMode && connectionStatus === ConnectionStatus.UNTESTED" class="absolute inset-0 rounded-xl border-2 border-transparent group-hover:border-primary/30 transition-all duration-300 pointer-events-none"></div>
    </component>

    <!-- Tooltip -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition ease-out duration-200"
        enter-from-class="opacity-0 translate-y-1"
        enter-to-class="opacity-100 translate-y-0"
        leave-active-class="transition ease-in duration-150"
        leave-from-class="opacity-100 translate-y-0"
        leave-to-class="opacity-0 translate-y-1"
      >
        <div
          v-if="showTooltip && tooltipPosition"
          ref="tooltipRef"
          :style="{
            position: 'fixed',
            left: `${tooltipPosition.x}px`,
            top: `${tooltipPosition.y}px`,
            zIndex: 10000
          }"
          :class="[
            'px-3 py-2 rounded-xl glass-card text-slate-900 dark:text-white text-xs whitespace-nowrap shadow-xl pointer-events-none transform -translate-x-1/2 border-slate-200/50 dark:border-slate-700/50',
            tooltipPosition.showAbove ? '-translate-y-full -mb-2' : 'mt-2'
          ]"
        >
          <!-- 网站名称 -->
          <div class="font-semibold text-slate-900 dark:text-white">
            {{ website.name }}
          </div>
          <!-- 箭头 -->
          <div :class="[
            'absolute left-1/2 -translate-x-1/2',
            tooltipPosition.showAbove
              ? 'top-full -mt-1'
              : 'bottom-full -mb-1'
          ]">
            <div class="size-2 rotate-45 bg-slate-900 dark:bg-slate-700"></div>
          </div>
        </div>
      </Transition>
    </Teleport>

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
import { ref, computed, nextTick } from 'vue'
import { useWebsitesStore } from '@/stores/websites'
import type { Website } from '@/types'
import { ConnectionStatus } from '@/types'
import ContextMenu, { type ContextMenuItem } from '@/components/common/ContextMenu.vue'

const props = defineProps<{
  website: Website
  isEditMode?: boolean
  isAggregateMode?: boolean
}>()

const emit = defineEmits<{
  edit: [website: Website]
  delete: [websiteId: number]
}>()

const websitesStore = useWebsitesStore()
const iconLoadError = ref(false)
const showTooltip = ref(false)
const cardRef = ref<HTMLElement | null>(null)
const tooltipRef = ref<HTMLElement | null>(null)
const tooltipPosition = ref<{ x: number; y: number; showAbove: boolean } | null>(null)

// 获取连接状态
const connectionStatus = computed(() => {
  return props.website.connectionStatus?.urlStatus || ConnectionStatus.UNTESTED
})

// 连接状态文本
const connectionStatusText = computed(() => {
  switch (connectionStatus.value) {
    case ConnectionStatus.AVAILABLE:
      return '主链接可连接'
    case ConnectionStatus.BACKUP_AVAILABLE:
      return '备用链接可连接'
    case ConnectionStatus.UNAVAILABLE:
      return '不可连接'
    case ConnectionStatus.CHECKING:
      return '检测中...'
    case ConnectionStatus.UNTESTED:
    default:
      return '未测试'
  }
})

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

// 计算 tooltip 位置
const updateTooltipPosition = async () => {
  if (!cardRef.value) return

  await nextTick()
  const rect = cardRef.value.getBoundingClientRect()
  let x = rect.left + rect.width / 2
  let y = rect.top
  let showAbove = true

  // 调整位置，避免超出视口
  if (tooltipRef.value) {
    await nextTick()
    const tooltipRect = tooltipRef.value.getBoundingClientRect()
    const tooltipHeight = tooltipRect.height || 60
    const spaceAbove = rect.top
    const spaceBelow = window.innerHeight - rect.bottom

    if (spaceAbove < tooltipHeight + 10 && spaceBelow > spaceAbove) {
      y = rect.bottom
      showAbove = false
    }

    if (x - tooltipRect.width / 2 < 10) {
      x = tooltipRect.width / 2 + 10
    }
    if (x + tooltipRect.width / 2 > window.innerWidth - 10) {
      x = window.innerWidth - tooltipRect.width / 2 - 10
    }
  }

  tooltipPosition.value = { x, y, showAbove }
}

// 鼠标进入
const handleMouseEnter = async () => {
  showTooltip.value = true
  await updateTooltipPosition()
}

// 鼠标离开
const handleMouseLeave = () => {
  showTooltip.value = false
  tooltipPosition.value = null
}

// 根据连接状态获取边框样式（氛围圈方案）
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
