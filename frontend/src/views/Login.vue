<template>
  <div class="min-h-screen relative overflow-hidden bg-gradient-to-br from-blue-500 via-cyan-500 to-teal-500">
    <!-- Animated Background Elements -->
    <div class="absolute inset-0 overflow-hidden">
      <div class="absolute -top-1/2 -left-1/2 w-full h-full bg-gradient-to-br from-cyan-400/30 to-blue-600/30 rounded-full blur-3xl animate-pulse"></div>
      <div class="absolute -bottom-1/2 -right-1/2 w-full h-full bg-gradient-to-tl from-teal-400/30 to-cyan-600/30 rounded-full blur-3xl animate-pulse" style="animation-delay: 1s;"></div>
    </div>

    <!-- Main Content -->
    <div class="relative min-h-screen flex items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div class="w-full max-w-md">
        <!-- Logo Section -->
        <div class="text-center mb-8 animate-slide-up">
          <div class="inline-flex items-center justify-center w-20 h-20 mb-6 rounded-2xl bg-white/20 backdrop-blur-xl border border-white/30 shadow-2xl">
            <span class="material-symbols-outlined text-5xl text-white">bookmark</span>
          </div>
          <h1 class="text-4xl font-bold text-white mb-3 tracking-tight">
            MyZone
          </h1>
          <p class="text-white/80 text-lg">
            您的个人导航空间
          </p>
        </div>

        <!-- Login Form Card -->
        <div class="glass-card p-8 md:p-10 animate-slide-up" style="animation-delay: 0.1s;">
          <form @submit.prevent="handleSubmit" class="space-y-6">
            <!-- Username Input -->
            <div class="space-y-2">
              <label
                for="username"
                class="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                用户名
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <span class="material-symbols-outlined text-slate-400 text-xl">person</span>
                </div>
                <input
                  id="username"
                  v-model="formData.username"
                  type="text"
                  required
                  class="glass-input w-full pl-12 pr-4 py-3.5 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:ring-2 focus:ring-primary/50"
                  placeholder="请输入用户名"
                  :disabled="authStore.isLoading"
                />
              </div>
            </div>

            <!-- Password Input -->
            <div class="space-y-2">
              <label
                for="password"
                class="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                密码
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <span class="material-symbols-outlined text-slate-400 text-xl">lock</span>
                </div>
                <input
                  id="password"
                  v-model="formData.password"
                  :type="showPassword ? 'text' : 'password'"
                  required
                  class="glass-input w-full pl-12 pr-12 py-3.5 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:ring-2 focus:ring-primary/50"
                  placeholder="请输入密码"
                  :disabled="authStore.isLoading"
                />
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors touch-target"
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
              class="p-4 rounded-xl bg-red-50/90 dark:bg-red-900/30 backdrop-blur-sm border border-red-200/50 dark:border-red-800/50 text-red-600 dark:text-red-400 text-sm animate-fade-in"
            >
              <div class="flex items-start gap-3">
                <span class="material-symbols-outlined text-xl mt-0.5">error</span>
                <span>{{ validationError || authStore.error }}</span>
              </div>
            </div>

            <!-- Submit Button -->
            <button
              type="submit"
              class="w-full glass-btn-primary py-4 px-6 rounded-xl font-semibold text-base touch-target flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
              :disabled="authStore.isLoading"
            >
              <span v-if="authStore.isLoading" class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
              <span>{{ authStore.isLoading ? '登录中...' : '登录' }}</span>
            </button>
          </form>

          <!-- Theme Toggle -->
          <div class="mt-8 pt-6 border-t border-slate-200/50 dark:border-slate-700/50">
            <div class="flex justify-center">
              <button
                class="flex items-center gap-2.5 px-5 py-2.5 rounded-xl glass-btn-secondary text-sm font-medium touch-target"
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
          <p class="text-white/60 text-sm">
            © 2025 MyZone. All rights reserved.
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

<style scoped>
@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.animate-spin {
  animation: spin 1s linear infinite;
}

/* Mobile responsive adjustments */
@media (max-width: 640px) {
  .glass-card {
    padding: 1.5rem !important;
  }
}
</style>
