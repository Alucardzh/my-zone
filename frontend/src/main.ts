import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Login from './views/Login.vue'
// Home（含 three.js 星图，包体积主体）按路由懒加载：登录页不再拉全量
const Home = () => import('./views/Home.vue')
import { useAuthStore } from './stores/auth'
import { useUIStore } from './stores/ui'
import './style.css'

// 统一使用深空主题，不再提供明暗切换
document.documentElement.classList.add('dark')

// 创建路由
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: Home,
      meta: { requiresAuth: true }
    },
    {
      path: '/login',
      name: 'login',
      component: Login,
      meta: { requiresAuth: false }
    }
  ]
})

// 开发环境的星图预览页：不要求登录，注入模拟数据。
// 仅在开发构建下注册；生产构建里 import.meta.env.DEV 为 false，整段被裁剪，
// 预览路由与模拟数据都不会进生产包。
if (import.meta.env.DEV) {
  router.addRoute({
    path: '/dev/starmap',
    name: 'dev-starmap',
    component: Home,
    meta: { requiresAuth: false, mockData: true }
  })
}

// 创建应用
const app = createApp(App)
const pinia = createPinia()

// 使用插件
app.use(pinia)
app.use(router)

// 初始化认证状态
const authStore = useAuthStore()
authStore.initAuth()

// 初始化 UI 状态
const uiStore = useUIStore()
uiStore.initUI()

// 路由守卫
router.beforeEach(async (to, _from, next) => {
  const requiresAuth = to.meta.requiresAuth
  const isAuthenticated = authStore.isAuthenticated

  // 如果路由需要认证
  if (requiresAuth) {
    if (!isAuthenticated) {
      // 未登录，跳转到登录页
      next('/login')
      return
    }

    // 已登录且有用户信息，直接放行
    if (authStore.user) {
      next()
      return
    }

    // 已登录但没有用户信息，尝试获取
    try {
      await authStore.fetchCurrentUser()
      next()
    } catch (error) {
      // token 无效，清除认证状态并跳转到登录页
      authStore.logout()
      next('/login')
    }
  } else if (to.path === '/login' && isAuthenticated) {
    // 已登录用户访问登录页，跳转到首页
    next('/')
  } else {
    next()
  }
})

// 挂载应用
app.mount('#app')
