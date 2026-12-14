// UI 状态管理
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useWebsitesStore } from './websites'
import type { SearchResult } from '@/components/galaxy/core/search'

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

  // 「星图始终三维」（阶段 4，设计 §5.13）：用户 2026-12-14 裁定——始终开启、删除开关、
  // 不开放给用户选择（平面状态的本意是减少开销，实际观感上无所谓平面状态）。
  // 摊平机制（flatness / flatPosition）保留在场景里但不触发；闲置巡航照常
  const always3D = ref(true)
  const toggleAlways3D = () => {
    // 开关已删除：保留动作避免引用点崩（无调用方），直接把状态钉在 true
    always3D.value = true
  }

  // 快速定位锁定的星球；null 表示没有锁定（瞄准框不显示、星球公转不冻结）
  const lockedPlanet = ref<LockedPlanetEntry | null>(null)
  const setLockedPlanet = (entry: LockedPlanetEntry | null) => {
    lockedPlanet.value = entry
  }

  /**
   * 快速定位的统一入口（Header 的回车与点击都走这里）：只改 store 状态，
   * 场景动作（场景侧锁定、镜头飞行）由 GalaxyView 监听 lockedPlanet / focusedCategoryId 完成——
   * Header 不碰场景，store 也不碰场景。设计 §5.8。
   */
  const requestLocate = (result: SearchResult) => {
    const target = result.target
    if (target.kind === 'planet') {
      // 目标在隐藏星团里：先恢复该星团显示（与侧边栏点分类一致，会记住设置）。
      // 恢复显示会改 category.visible → structureKey 加了 visible 位后自动触发场景重建，星球节点才有
      const websitesStore = useWebsitesStore()
      if (target.hiddenCluster && websitesStore.isCategoryHidden(target.clusterId)) {
        websitesStore.toggleCategoryVisibility(target.clusterId)
      }
      // 锁定星球：GalaxyView 的监听负责场景侧锁定与镜头飞行
      setLockedPlanet({
        planetId: target.id,
        clusterId: target.clusterId,
        name: target.name,
        host: hostOfUrl(target.url)
      })
    } else {
      // 星团行 = 聚焦该星团（走 GalaxyView 的 focusedCategoryId 监听，飞聚焦视角）；
      // 聚焦不锁星球：先清掉锁定（若在场景里它还亮着瞄准框），设计 §5.8「聚焦该星团」
      setLockedPlanet(null)
      focusCategory(target.id)
    }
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

  /** 网址的主机名；解析失败时退化用整个字符串（与 core/search.ts 的 planetUrlText 同口径） */
  const hostOfUrl = (url: string): string => {
    try {
      return new URL(url).host
    } catch {
      return url
    }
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
    requestLocate,
    searchActiveRow,
    toggleSidebar,
    showSidebar,
    hideSidebar,
    toggleEditMode,
    enterEditMode,
    exitEditMode,
    focusCategory,
    always3D,
    toggleAlways3D,
    initUI
  }
})
