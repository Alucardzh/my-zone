<template>
  <div class="min-h-screen relative overflow-hidden bg-background-light dark:bg-background-dark transition-colors">
    <!-- 便当盒装饰色块 -->
    <div class="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      <div class="absolute -top-16 -left-16 size-72 rounded-[2.5rem] bg-primary-200/40 dark:bg-primary-800/20 -rotate-6"></div>
      <div class="absolute top-1/4 -right-20 size-80 rounded-[2.5rem] bg-wheat-200/50 dark:bg-wheat-500/10 rotate-6"></div>
      <div class="absolute -bottom-24 left-1/3 size-80 rounded-[2.5rem] bg-stone-200/50 dark:bg-zinc-800/40 rotate-3"></div>
    </div>

    <!-- Main Content -->
    <div class="relative min-h-screen flex items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div class="w-full max-w-md">
        <!-- Logo Section -->
        <div class="flex flex-col items-center text-center mb-8 animate-slide-up">
          <div class="brand-mark flex items-center justify-center size-16 mb-5">
            <span class="material-symbols-outlined text-4xl">eco</span>
          </div>
          <h1 class="text-3xl font-bold text-stone-900 dark:text-zinc-50 mb-2 tracking-tight">
            麦粽 MyZone
          </h1>
          <p class="text-stone-500 dark:text-zinc-400">
            我的个人导航空间
          </p>
        </div>

        <!-- Login Form Card -->
        <div class="bento-card rounded-3xl p-8 md:p-10 animate-slide-up" style="animation-delay: 0.1s;">
          <form @submit.prevent="handleSubmit" class="space-y-5">
            <!-- Username Input -->
            <div class="space-y-2">
              <label
                for="username"
                class="block text-sm font-semibold text-stone-700 dark:text-zinc-300"
              >
                用户名
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <span class="material-symbols-outlined text-stone-400 dark:text-zinc-500 text-xl">person</span>
                </div>
                <input
                  id="username"
                  v-model="formData.username"
                  type="text"
                  required
                  class="bento-input w-full pl-12 pr-4 py-3.5 rounded-full"
                  placeholder="请输入用户名"
                  :disabled="authStore.isLoading"
                />
              </div>
            </div>

            <!-- Password Input -->
            <div class="space-y-2">
              <label
                for="password"
                class="block text-sm font-semibold text-stone-700 dark:text-zinc-300"
              >
                密码
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <span class="material-symbols-outlined text-stone-400 dark:text-zinc-500 text-xl">lock</span>
                </div>
                <input
                  id="password"
                  v-model="formData.password"
                  :type="showPassword ? 'text' : 'password'"
                  required
                  class="bento-input w-full pl-12 pr-12 py-3.5 rounded-full"
                  placeholder="请输入密码"
                  :disabled="authStore.isLoading"
                />
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 pr-4 flex items-center text-stone-400 hover:text-stone-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors touch-target"
                  @click="showPassword = !showPassword"
                >
                  <span class="material-symbols-outlined text-xl">
                    {{ showPassword ? 'visibility_off' : 'visibility' }}
                  </span>
                </button>
              </div>
            </div>

            <!-- Error Message -->
            <div
              v-if="authStore.error || validationError"
              class="p-4 rounded-2xl bg-red-50 dark:bg-red-900/30 border border-red-200/70 dark:border-red-800/50 text-red-600 dark:text-red-400 text-sm animate-fade-in"
            >
              <div class="flex items-start gap-3">
                <span class="material-symbols-outlined text-xl mt-0.5">error</span>
                <span>{{ validationError || authStore.error }}</span>
              </div>
            </div>

            <!-- Submit Button -->
            <button
              type="submit"
              class="btn-primary w-full rounded-full py-3.5 px-6 font-semibold text-base touch-target flex items-center justify-center gap-3"
              :disabled="authStore.isLoading"
            >
              <span v-if="authStore.isLoading" class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
              <span>{{ authStore.isLoading ? '登录中...' : '登录' }}</span>
            </button>
          </form>

          <!-- Theme Toggle -->
          <div class="mt-8 pt-6 border-t border-stone-200/80 dark:border-zinc-800">
            <div class="flex justify-center">
              <button
                class="btn-secondary flex items-center gap-2.5 px-5 py-2.5 rounded-full text-sm font-medium touch-target"
                @click="themeStore.toggleTheme()"
              >
                <span class="material-symbols-outlined text-lg">
                  {{ themeStore.themeMode === 'light' ? 'light_mode' : themeStore.themeMode === 'dark' ? 'dark_mode' : 'auto_mode' }}
                </span>
                <span>{{ themeStore.themeMode === 'light' ? '浅色模式' : themeStore.themeMode === 'dark' ? '深色模式' : '自动模式' }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="mt-8 text-center animate-slide-up" style="animation-delay: 0.2s;">
          <p class="text-stone-400 dark:text-zinc-600 text-sm">
            © 2025 麦粽 MyZone · 我的地盘我做主
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useThemeStore } from '@/stores/theme'

const router = useRouter()
const authStore = useAuthStore()
const themeStore = useThemeStore()

const showPassword = ref(false)
const validationError = ref<string | null>(null)

const formData = ref({
  username: '',
  password: ''
})

// 表单验证
const validateForm = (): boolean => {
  validationError.value = null

  if (formData.value.username.length < 3) {
    validationError.value = '用户名至少需要 3 个字符'
    return false
  }

  if (formData.value.password.length < 6) {
    validationError.value = '密码至少需要 6 个字符'
    return false
  }

  return true
}

// 提交表单
const handleSubmit = async () => {
  if (!validateForm()) {
    return
  }

  const success = await authStore.login({
    username: formData.value.username,
    password: formData.value.password
  })

  if (success) {
    router.push('/')
  }
}

onMounted(() => {
  themeStore.initTheme()

  if (authStore.isAuthenticated) {
    router.push('/')
  }
})
</script>
