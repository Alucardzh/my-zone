// UI 状态管理
import { defineStore } from 'pinia'
import { ref } from 'vue'

// 快速定位锁定的星球（设计 §5.8）：planetId / clusterId 供场景定位目标，name / host 给瞄准框文字。
// 由 Header 的回车 / 点击写入；真正的镜头飞行与瞄准框显示由 Task 6 的 store 动作编排
export type LockedPlanetEntry = {
  planetId: number
  clusterId: number
  name: string
  host: string
}

export const useUIStore = defineStore('ui', () => {
  // 侧边栏默认完全隐藏，星团获得全屏空间
  const isSidebarCollapsed = ref(true)
  const isEditMode = ref(false)
  // 镜头聚焦的分类（null 表示全景）
  const focusedCategoryId = ref<number | null>(null)
  // 侧边栏触发「添加分类」对话框的请求计数
  const addCategoryRequest = ref(0)

  // 快速定位锁定的星球；null 表示没有锁定（瞄准框不显示、星球公转不冻结）
  const lockedPlanet = ref<LockedPlanetEntry | null>(null)
  const setLockedPlanet = (entry: LockedPlanetEntry | null) => {
    lockedPlanet.value = entry
  }

  // 搜索结果列表的高亮行下标（↑↓ 移动，默认 0；Header 维护，Task 6 的编排也会读它）
  const searchActiveRow = ref(0)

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
    lockedPlanet,
    setLockedPlanet,
    searchActiveRow,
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
