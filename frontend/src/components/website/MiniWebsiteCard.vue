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
      class="absolute -top-1 -right-1 z-20 flex items-center justify-center size-4 rounded-full bg-red-500 text-white hover:bg-red-600 transition-all shadow hover:scale-125"
      @click.prevent="handleDelete"
    >
      <span class="material-symbols-outlined text-[10px]">close</span>
    </button>

    <!-- Card Container：迷你饭团 -->
    <component
      :is="isEditMode ? 'button' : 'button'"
      :class="[
        'w-full flex aspect-square flex-col items-center justify-center rounded-2xl text-center transition-all duration-200 relative overflow-hidden',
        // 聚合模式直接坐在便当格上，其他模式是独立小卡片
        isAggregateMode
          ? 'p-1.5 hover:scale-105'
          : 'bento-card bento-card-hover p-1.5'
      ]"
      @click="handleClick"
      @contextmenu="handleContextMenu"
    >
      <!-- 连接状态点（非编辑模式且有状态时） -->
      <span
        v-if="!isEditMode && connectionStatus !== ConnectionStatus.UNTESTED"
        :class="['absolute top-1.5 right-1.5 z-10 size-1.5 rounded-full', statusDotClass]"
        :title="connectionStatusText"
      ></span>

      <!-- Icon Container -->
      <div :class="[
        'relative flex items-center justify-center rounded-xl transition-all duration-200 overflow-hidden',
        isAggregateMode ? 'size-8' : 'size-7 bg-stone-100 dark:bg-zinc-800',
        'group-hover:scale-110'
      ]">
        <!-- Icon Image -->
        <img
          v-if="website.icon && !iconLoadError"
          :src="`/api/icons/${website.icon}`"
          :alt="website.name"
          class="relative z-10 size-4 object-contain transition-transform duration-200 group-hover:scale-110"
          @error="iconLoadError = true"
        />
        <!-- Fallback：站名首字占位 -->
        <span v-else class="relative z-10 text-sm font-bold text-primary-600 dark:text-primary-400 select-none">
          {{ fallbackChar }}
        </span>
      </div>

      <!-- Edit Mode Overlay -->
      <div
        v-if="isEditMode"
        class="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-zinc-900/60 rounded-[15px] backdrop-blur-[2px] transition-all duration-200"
      >
        <span class="material-symbols-outlined text-lg text-primary">edit</span>
      </div>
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
            'bento-card rounded-full px-3.5 py-1.5 text-xs whitespace-nowrap pointer-events-none transform -translate-x-1/2',
            tooltipPosition.showAbove ? '-translate-y-full -mb-2' : 'mt-2'
          ]"
        >
          <!-- 网站名称 + 状态点 -->
          <div class="flex items-center gap-1.5">
            <span
              v-if="connectionStatus !== ConnectionStatus.UNTESTED"
              :class="['size-1.5 rounded-full', statusDotClass]"
            ></span>
            <span class="font-semibold text-stone-900 dark:text-zinc-50">
              {{ website.name }}
            </span>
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

// 图标缺失时的首字占位
const fallbackChar = computed(() =>
  (props.website.name?.trim() || '?').charAt(0).toUpperCase()
)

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
</script>
