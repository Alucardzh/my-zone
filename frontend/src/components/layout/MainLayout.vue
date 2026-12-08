<template>
  <div class="relative h-screen w-screen overflow-hidden bg-[#05070f] text-slate-100">
    <!-- 侧边栏：完全隐藏 / 抽屉展开 -->
    <Sidebar />

    <!-- 星团画布铺满全屏，Header 浮在上面 -->
    <div class="relative h-full w-full">
      <Header />
      <main class="absolute inset-0">
        <slot />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import Sidebar from './Sidebar.vue'
import Header from './Header.vue'
</script>
