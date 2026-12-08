// UI 状态管理
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useUIStore = defineStore('ui', () => {
  // 侧边栏默认完全隐藏，星团获得全屏空间
  const isSidebarCollapsed = ref(true)
  const isEditMode = ref(false)
  // 镜头聚焦的分类（null 表示全景）
  const focusedCategoryId = ref<number | null>(null)
  // 侧边栏触发「添加分类」对话框的请求计数
  const addCategoryRequest = ref(0)

  const toggleSidebar = () => {
    isSidebarCollapsed.value = !isSidebarCollapsed.value
    localStorage.setItem('sidebarCollapsed', String(isSidebarCollapsed.value))
  }

  const showSidebar = () => {
    isSidebarCollapsed.value = false
    localStorage.setItem('sidebarCollapsed', 'false')
  }

  const hideSidebar = () => {
    isSidebarCollapsed.value = true
    localStorage.setItem('sidebarCollapsed', 'true')
  }

  const toggleEditMode = () => {
    isEditMode.value = !isEditMode.value
  }

  const enterEditMode = () => {
    isEditMode.value = true
  }

  const exitEditMode = () => {
    isEditMode.value = false
  }

  // 聚焦某个星团；传 null 回到全景
  const focusCategory = (categoryId: number | null) => {
    focusedCategoryId.value = categoryId
  }

  const requestAddCategory = () => {
    addCategoryRequest.value += 1
  }

  const initUI = () => {
    const saved = localStorage.getItem('sidebarCollapsed')
    if (saved !== null) {
      isSidebarCollapsed.value = saved === 'true'
    } else {
      isSidebarCollapsed.value = true
    }
  }

  return {
    isSidebarCollapsed,
    isEditMode,
    focusedCategoryId,
    addCategoryRequest,
    requestAddCategory,
    toggleSidebar,
    showSidebar,
    hideSidebar,
    toggleEditMode,
    enterEditMode,
    exitEditMode,
    focusCategory,
    initUI
  }
})
