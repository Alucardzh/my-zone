<template>
  <!-- 星图亮度设置面板（2026-12-14）：居中模态卡片，三条水平滑杆实时生效。
    Teleport 到 body：不受星图画布 / 侧边栏的层叠上下文影响，点遮罩关闭 -->
  <Teleport to="body">
    <div
      v-if="uiStore.brightnessPanelVisible"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
      @click.self="uiStore.hideBrightnessPanel()"
    >
      <div
        class="w-full max-w-md rounded-2xl border border-white/10 bg-[#0a0f1c]/95 p-6 shadow-2xl backdrop-blur-xl"
        @click.stop
      >
        <!-- 标题栏 + 关闭 -->
        <div class="mb-5 flex items-center justify-between">
          <h2 class="flex items-center gap-2 text-sm font-semibold text-white">
            <span class="material-symbols-outlined text-lg">tune</span>
            星图亮度
          </h2>
          <button
            class="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            title="关闭"
            @click="uiStore.hideBrightnessPanel()"
          >
            <span class="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        <!-- 三条滑杆 -->
        <div class="space-y-5">
          <label v-for="slider in sliders" :key="slider.key" class="block">
            <span class="mb-2 flex items-center justify-between text-sm text-slate-300">
              <span>{{ slider.label }}</span>
              <span class="font-mono text-xs text-slate-500">{{ slider.key === 'idleSeconds' ? Math.round(uiStore.brightness[slider.key as SliderKey]) : uiStore.brightness[slider.key as SliderKey].toFixed(2) }}</span>
            </span>
            <input
              type="range"
              :min="slider.min"
              :max="slider.max"
              :step="slider.step ?? 0.01"
              :value="uiStore.brightness[slider.key as SliderKey]"
              class="w-full accent-primary-400"
              :title="slider.hint"
              @input="uiStore.setBrightness({ [slider.key]: Number(($event.target as HTMLInputElement).value) })"
            />
            <span class="mt-1 block text-[11px] text-slate-500">{{ slider.hint }}</span>
          </label>
        </div>

        <!-- 说明 + 恢复默认 -->
        <div class="mt-5 flex items-end justify-between gap-3 border-t border-white/10 pt-3">
          <p class="text-[11px] leading-relaxed text-slate-500">
            拖动立即生效并自动保存（localStorage）。全部恢复出厂值用右边按钮。
          </p>
          <button
            class="flex-shrink-0 rounded-full border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-white/20 hover:text-white"
            title="把全部滑杆恢复到出厂默认值"
            @click="uiStore.resetBrightness()"
          >
            恢复默认
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useUIStore } from '@/stores/ui'
import type { Brightness } from '@/stores/ui'

const uiStore = useUIStore()

/** 三条滑杆的定义：键、标签、范围与提示（min / max 之外还传给 range 的 step 统一 0.01） */
type SliderKey = keyof Brightness
type SliderDef = { key: SliderKey; label: string; min: number; max: number; step?: number; hint: string }
const sliders: SliderDef[] = [
  {
    key: 'focusBloom',
    label: '聚焦辉光',
    min: 0,
    max: 0.9,
    hint: '聚焦星团时的辉光强度（低 = 画面更干净）'
  },
  {
    key: 'coreGlow',
    label: '星团核心亮度',
    min: 0,
    max: 1,
    hint: '聚焦星团中央核心的剩余亮度'
  },
  {
    key: 'planetGlow',
    label: '星球亮度',
    min: 0,
    max: 1,
    hint: '聚焦时星球的剩余亮度（0 = 剪影，只留图标）'
  },
  {
    key: 'cruiseSpeed',
    label: '巡航速度',
    min: 0.05,
    max: 3,
    step: 0.05,
    hint: '闲置巡航时镜头环绕的角速度（度/秒）'
  },
  {
    key: 'cometTail',
    label: '彗尾长度',
    min: 0.2,
    max: 1.5,
    step: 0.05,
    hint: '星球身后光尾的长度（星球半径的倍数）'
  },
  {
    key: 'idleSeconds',
    label: '闲置进入巡航',
    min: 15,
    max: 300,
    step: 5,
    hint: '无操作多少秒后进入闲置巡航（整数秒）'
  }
]

/** Esc 关闭：面板开着时拦截星图的 Esc（退出聚焦），只关面板 */
const onWindowKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && uiStore.brightnessPanelVisible) {
    event.stopPropagation()
    uiStore.hideBrightnessPanel()
  }
}
onMounted(() => window.addEventListener('keydown', onWindowKeydown, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKeydown, true))
</script>
