// UI 状态管理
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useWebsitesStore } from './websites'
import { COMET, FORM, RENDER } from '@/components/galaxy/settings'
import type { SearchResult } from '@/components/galaxy/core/search'

/** 亮度与行为面板的滑杆值：三亮度为 0–1 比例，三项行为带各自单位 */
export interface Brightness {
  focusBloom: number
  coreGlow: number
  planetGlow: number
  /** 巡航环绕角速度（度/秒） */
  cruiseSpeed: number
  /** 彗尾点间距系数（彗尾长度 = 星球半径 × 该系数 × 点数） */
  cometTail: number
  /** 进入闲置巡航的等待时长（秒） */
  idleSeconds: number
}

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

  // ============ 亮度设置面板（2026-12-14） ============
  // 三个滑杆的值：聚焦辉光（聚焦足时的 bloom strength）、星团核心亮度、星球亮度。
  // 持久化到 localStorage（键 starmapBrightness）；加载时逐字段校验，越界 / 缺失回退默认。
  // setBrightness 会立即把值写进 settings.ts 的 RENDER 对应字段——GalaxyView 的聚焦调光
  // 链路读 RENDER.*，运行时改字段即全局生效（settings.ts 里的值只是出厂默认）
  const BRIGHTNESS_DEFAULT: Brightness = { focusBloom: 0.1, coreGlow: 0.3, planetGlow: 0, cruiseSpeed: 0.15, cometTail: 0.55, idleSeconds: 60 }
  const BRIGHTNESS_LIMITS: Record<keyof Brightness, { min: number; max: number }> = {
    focusBloom: { min: 0, max: 0.9 },
    coreGlow: { min: 0, max: 1 },
    planetGlow: { min: 0, max: 1 },
    cruiseSpeed: { min: 0.05, max: 3 },
    cometTail: { min: 0.2, max: 1.5 },
    idleSeconds: { min: 15, max: 300 }
  }
  const BRIGHTNESS_KEY = 'starmapBrightness'

  // 从 localStorage 读回（越界 / 缺失 / 坏 JSON 逐字段回退默认）
  const loadBrightness = (): Brightness => {
    const result = { ...BRIGHTNESS_DEFAULT }
    try {
      const raw = localStorage.getItem(BRIGHTNESS_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Brightness>
        for (const key of Object.keys(BRIGHTNESS_DEFAULT) as Array<keyof Brightness>) {
          const value = saved[key]
          const { min, max } = BRIGHTNESS_LIMITS[key]
          if (typeof value === 'number' && value >= min && value <= max) result[key] = value
        }
      }
    } catch (err) {
      console.error('读取亮度设置失败，回退默认值:', err)
    }
    return result
  }

  const brightness = ref(loadBrightness())

  // 把当前值应用到 RENDER（运行时覆盖出厂默认）：核心亮度 / 星球亮度直接覆盖对应字段；
  // 聚焦辉光写到 focusBloomStrength（bloomStrength 是非聚焦基准，不能被面板覆盖）
  const applyBrightness = (): void => {
    RENDER.focusBloomStrength = brightness.value.focusBloom
    RENDER.coreFocusScale = brightness.value.coreGlow
    RENDER.planetFocusScale = brightness.value.planetGlow
    // 行为三项：FORM 是模块级对象，运行时改字段即全局生效（GalaxyView 每帧读 FORM）
    FORM.cruiseSpeedDegPerSec = brightness.value.cruiseSpeed
    FORM.idleSeconds = brightness.value.idleSeconds
    COMET.tailSpacingFactor = brightness.value.cometTail
  }

  // 合并写回 + 应用（面板滑杆 @input 直接调）
  const setBrightness = (patch: Partial<Brightness>): void => {
    brightness.value = { ...brightness.value, ...patch }
    localStorage.setItem(BRIGHTNESS_KEY, JSON.stringify(brightness.value))
    applyBrightness()
  }

  // 亮度面板的显隐（Header 的齿轮开、遮罩 / Esc 关）
  const brightnessPanelVisible = ref(false)
  const showBrightnessPanel = () => { brightnessPanelVisible.value = true }
  const hideBrightnessPanel = () => { brightnessPanelVisible.value = false }

  /** 恢复默认亮度与行为（面板的「恢复默认」按钮）：清 localStorage 并重设 RENDER / FORM */
  const resetBrightness = (): void => {
    brightness.value = { ...BRIGHTNESS_DEFAULT }
    localStorage.removeItem(BRIGHTNESS_KEY)
    applyBrightness()
  }

  // store 初始化即应用一次：刷新页面后面板值（localStorage）直接生效，不等用户开面板
  applyBrightness()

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
    brightness,
    setBrightness,
    resetBrightness,
    brightnessPanelVisible,
    showBrightnessPanel,
    hideBrightnessPanel,
    initUI
  }
})
