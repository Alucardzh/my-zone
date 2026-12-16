// 网站数据管理
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Website, Category, WebsiteConnectionStatus } from '@/types'
import { ConnectionStatus } from '@/types'
import { 
  getCategoriesApi, 
  createCategoryApi,
  updateCategoryApi,
  deleteCategoryApi 
} from '@/api/categories'
import {
  getWebsitesApi,
  createWebsiteApi,
  updateWebsiteApi,
  deleteWebsiteApi,
  visitWebsiteApi,
  refreshIconApi,
  type WebsiteResponse,
  type WebsiteUpdatePayload
} from '@/api/websites'
import { heatAfterClick, parseHeatAt } from '@/components/galaxy/core/heat'
import { handleApiError, rawFetch } from '@/api/common'

// 表单/拖拽提交用的网站数据：back_url、description 允许 null，表示"清空该字段"
export type WebsiteFormInput = Partial<Omit<Website, 'id' | 'back_url' | 'description' | 'icon_url'>> & {
  back_url?: string | null
  description?: string | null
  icon_url?: string | null
}

// 新建网站时 name、url 必填
export type WebsiteCreateInput = WebsiteFormInput & {
  name: string
  url: string
}

/**
 * 更新网站时提交出去的字段：表单 / 拖拽给的更新里只有这几项会写进记录（接口路径与预览沙盒共用）
 */
const pickWebsiteUpdate = (updates: WebsiteFormInput): WebsiteUpdatePayload => ({
  name: updates.name,
  url: updates.url,
  back_url: updates.back_url,
  description: updates.description,
  category_id: updates.category_id,
  sort_order: updates.sort_order,
  icon: updates.icon,
  icon_url: updates.icon_url
})

/**
 * 预览沙盒里的「更新」按接口的口径算：接口路径上字段要经 JSON 序列化才发得出去，
 * 值为 undefined 的字段不会发出（后端按「不改」处理），本地改也一样
 */
const serializedFields = <T>(fields: Partial<T>): Partial<T> => JSON.parse(JSON.stringify(fields))

export const useWebsitesStore = defineStore('websites', () => {
  const websites = ref<Website[]>([])
  const categories = ref<Category[]>([])
  const collapsedCategories = ref<Set<number>>(new Set())
  const hiddenCategories = ref<Set<number>>(new Set())
  const searchQuery = ref('')
  const isLoading = ref(false)
  const error = ref<string | null>(null)
  // 开发预览页（/dev/starmap）的沙盒：true 时本 store 里是模拟数据，不是后端的数据（见下面「开发预览的沙盒」）
  const isPreview = ref(false)

  // 连接检测状态（仅手动触发）
  const isCheckingConnections = ref(false)
  const checkProgress = ref({ done: 0, total: 0 })
  // 手动检测时的并发数
  const CHECK_CONCURRENCY = 5

  // 获取过滤后的网站列表
  const filteredWebsites = computed(() => {
    if (!searchQuery.value) return websites.value
    
    const query = searchQuery.value.toLowerCase()
    return websites.value.filter(site => 
      site.name.toLowerCase().includes(query)
    )
  })

  // 按分类分组网站
  const websitesByCategory = computed(() => {
    const grouped: Record<number, Website[]> = {}
    
    categories.value.forEach(cat => {
      grouped[cat.id] = filteredWebsites.value
        .filter(site => site.category_id === cat.id)
        .sort((a, b) => (b.sort_order || 0) - (a.sort_order || 0)) // 按sort_order降序排列
    })
    
    return grouped
  })

  // 切换分类折叠状 
  const toggleCategory = (categoryId: number) => {
    if (collapsedCategories.value.has(categoryId)) {
      collapsedCategories.value.delete(categoryId)
    } else {
      collapsedCategories.value.add(categoryId)
    }
  }

  // 检查分类是否折 
  const isCategoryCollapsed = (categoryId: number) => {
    return collapsedCategories.value.has(categoryId)
  }

  // 切换分类可见 
  const toggleCategoryVisibility = (categoryId: number) => {
    if (hiddenCategories.value.has(categoryId)) {
      hiddenCategories.value.delete(categoryId)
    } else {
      hiddenCategories.value.add(categoryId)
    }
    saveCategoryVisibility()
  }

  // 判断分类是否隐藏
  const isCategoryHidden = (categoryId: number) => {
    return hiddenCategories.value.has(categoryId)
  }

  // 获取可见的分类列 
  const visibleCategories = computed(() => {
    return categories.value.filter(cat => !hiddenCategories.value.has(cat.id))
  })

  // 获取有搜索结果的可见分类列表（用于搜索时隐藏空分类）
  const visibleCategoriesWithResults = computed(() => {
    // 如果没有搜索，返回所有可见分 
    if (!searchQuery.value) {
      return visibleCategories.value
    }
    
    // 有搜索时，只返回有匹配结果的分类
    return visibleCategories.value.filter(cat => {
      const websites = websitesByCategory.value[cat.id] || []
      return websites.length > 0
    })
  })

  // 保存分类可见性到 localStorage
  const saveCategoryVisibility = () => {
    // 预览状态下只改内存：模拟分类的隐藏状态不落盘（离开预览时按 localStorage 读回，见 leavePreview）
    if (isPreview.value) return
    // 保存 localStorage
    const hiddenArray = Array.from(hiddenCategories.value)
    localStorage.setItem('hiddenCategories', JSON.stringify(hiddenArray))
  }

  //  localStorage 加载分类可见 
  const loadCategoryVisibility = () => {
    try {
      const saved = localStorage.getItem('hiddenCategories')
      if (saved) {
        const hiddenArray = JSON.parse(saved) as number[]
        hiddenCategories.value = new Set(hiddenArray)
      }
    } catch (err) {
      console.error('Failed to load category visibility:', err)
    }
  }

  // ============ 开发预览的沙盒 ============
  // 开发预览页（/dev/starmap）把 store 换成模拟数据：isPreview 为 true 期间，本 store 里的不是后端的数据。
  // 七个写动作（增删改分类与网站、上报访问）只改本地状态、不调接口，返回值的形状与接口路径一致；
  // fetchCategories / fetchWebsites / initData 直接返回，不会用真实数据盖掉模拟数据

  /** 进入开发预览：store 换成给定的模拟数据（只在开发环境的预览页上调用，见 views/Home.vue） */
  const enterPreview = (previewCategories: Category[], previewWebsites: Website[]) => {
    isPreview.value = true
    categories.value = [...previewCategories]
    websites.value = [...previewWebsites]
  }

  /**
   * 离开开发预览：清掉模拟数据，回到真实数据（调用方随后用 initData 加载）。
   * 分类的隐藏状态按 localStorage 读回——预览期间对它的改动只在内存里
   */
  const leavePreview = () => {
    isPreview.value = false
    categories.value = []
    websites.value = []
    hiddenCategories.value = new Set()
    loadCategoryVisibility()
  }

  /** 预览里新增一条记录的 id：现有分类与网站里最大的 id 再加 1 */
  const nextPreviewId = (): number => {
    let max = 0
    for (const category of categories.value) max = Math.max(max, category.id)
    for (const site of websites.value) max = Math.max(max, site.id)
    return max + 1
  }

  /** 预览里改一条分类：返回改完的记录（与接口的返回同形），调用方再把它合进列表 */
  const updateCategoryInPreview = (categoryId: number, updates: Partial<Category>): Category => {
    const previous = categories.value.find(cat => cat.id === categoryId)
    if (!previous) throw new Error('分类不存在')
    return { ...previous, ...serializedFields(updates) }
  }

  /** 预览里改一条网站：只动提交出去的那几个字段（pickWebsiteUpdate），其余同 updateCategoryInPreview */
  const updateWebsiteInPreview = (websiteId: number, updates: WebsiteFormInput): Website => {
    const previous = websites.value.find(site => site.id === websiteId)
    if (!previous) throw new Error('网站不存在')
    // 类型按接口的返回算：接口路径上并进记录的就是一个 WebsiteResponse（清空的字段后端实际回 null，类型里没写出来）
    const fields = serializedFields(pickWebsiteUpdate(updates)) as WebsiteResponse
    return { ...previous, ...fields }
  }

  // 添加分类
  const addCategory = async (category: Omit<Category, 'id'>) => {
    isLoading.value = true
    error.value = null
    
    try {
      const newCategory: Category = isPreview.value
        ? // 预览沙盒：不发请求，在本地加一条
          { ...category, id: nextPreviewId() }
        : await createCategoryApi({
        name: category.name,
        icon: category.icon,
        description: category.description,
        sort_order: category.sort_order || 0
        })
      categories.value.push(newCategory)
      return newCategory
    } catch (err) {
      error.value = handleApiError(err)
      throw err
    } finally {
      isLoading.value = false
    }
  }

  // 更新分类
  const updateCategory = async (categoryId: number, updates: Partial<Category>) => {
    // 不显示全局loading，使用乐观更新
    error.value = null
    
    try {
      const updatedCategory: Category = isPreview.value
        ? // 预览沙盒：在本地改
          updateCategoryInPreview(categoryId, updates)
        : await updateCategoryApi(categoryId, updates)
      const index = categories.value.findIndex(cat => cat.id === categoryId)
      if (index !== -1) {
        // 合并服务器返回的数据
        categories.value[index] = { ...categories.value[index], ...updatedCategory }
      }
      return updatedCategory
    } catch (err) {
      error.value = handleApiError(err)
      throw err
    }
  }

  // 删除分类
  const deleteCategory = async (categoryId: number) => {
    isLoading.value = true
    error.value = null
    
    try {
      // 预览沙盒：不发请求，只删本地的
      if (!isPreview.value) await deleteCategoryApi(categoryId)
      // 删除分类下的所有网 
      websites.value = websites.value.filter(site => site.category_id !== categoryId)
      // 删除分类
      categories.value = categories.value.filter(cat => cat.id !== categoryId)
    } catch (err) {
      error.value = handleApiError(err)
      throw err
    } finally {
      isLoading.value = false
    }
  }

  // 添加网站
  const addWebsite = async (website: WebsiteCreateInput) => {
    isLoading.value = true
    error.value = null
    
    try {
      // 预览沙盒：不发请求，在本地加一条，id 接在现有最大的 id 后面
      const newWebsite: Website = isPreview.value
        ? {
            id: nextPreviewId(),
            name: website.name,
            url: website.url,
            back_url: website.back_url ?? undefined,
            description: website.description ?? undefined,
            category_id: website.category_id,
            sort_order: website.sort_order || 0,
            icon: website.icon,
            icon_url: website.icon_url ?? undefined,
            heat: 0,
            heat_at: null
          }
        : await createWebsiteApi({
        name: website.name,
        url: website.url,
        back_url: website.back_url,
        description: website.description,
        category_id: website.category_id,
        sort_order: website.sort_order || 0,
        icon: website.icon,
        icon_url: website.icon_url,
        })
      websites.value.push(newWebsite)
      return newWebsite
    } catch (err) {
      error.value = handleApiError(err)
      throw err
    } finally {
      isLoading.value = false
    }
  }

  // 更新网站
  const updateWebsite = async (websiteId: number, updates: WebsiteFormInput) => {
    // 不显示全局loading，使用乐观更新
    error.value = null
    
    try {
      // 预览沙盒：在本地改（只动提交出去的那几个字段）
      const updatedWebsite: Website = isPreview.value
        ? updateWebsiteInPreview(websiteId, updates)
        : await updateWebsiteApi(websiteId, pickWebsiteUpdate(updates))
      
      const index = websites.value.findIndex(site => site.id === websiteId)
      if (index !== -1) {
        const previous = websites.value[index]
        // 链接发生变化时，旧的连接状态已失效，重置为未测试（等待手动重新检测）
        const linkChanged =
          (updates.url !== undefined && updates.url !== previous.url) ||
          (updates.back_url !== undefined && (updates.back_url || null) !== (previous.back_url || null))

        // 合并服务器返回的数据
        websites.value[index] = { ...previous, ...updatedWebsite }
        if (linkChanged) {
          websites.value[index].connectionStatus = undefined
        }
      }
      return updatedWebsite
    } catch (err) {
      error.value = handleApiError(err)
      throw err
    }
  }

  // 删除网站
  const deleteWebsite = async (websiteId: number) => {
    isLoading.value = true
    error.value = null
    
    try {
      // 预览沙盒：不发请求，只删本地的
      if (!isPreview.value) await deleteWebsiteApi(websiteId)
      websites.value = websites.value.filter(site => site.id !== websiteId)
    } catch (err) {
      error.value = handleApiError(err)
      throw err
    } finally {
      isLoading.value = false
    }
  }

  // 记录一次访问：本地先按半衰期折算并累加本次点击立即生效，再上报后端取回权威值。
  // 热度只是星图布局的参考，任何失败都吞掉：不回滚、不提示、不抛出，不影响打开网站。
  const recordVisit = async (websiteId: number) => {
    const index = websites.value.findIndex(site => site.id === websiteId)
    if (index === -1) return

    const previous = websites.value[index]
    const heatAt = Date.now()
    websites.value[index].heat = heatAfterClick(
      previous.heat ?? 0,
      parseHeatAt(previous.heat_at),
      heatAt,
    )
    websites.value[index].heat_at = new Date(heatAt).toISOString()

    // 预览沙盒里没有后端可上报：只留本地的乐观热度
    if (isPreview.value) return

    try {
      const result = await visitWebsiteApi(websiteId)
      // await 之后重新按 id 定位：期间数据可能被刷新/删除
      const current = websites.value.find(site => site.id === websiteId)
      if (current) {
        current.heat = result.heat
      }
    } catch (err) {
      // 上报失败不提示、不回滚，不影响打开网站；留一条控制台警告便于排查
      console.warn('上报网站访问失败:', err)
    }
  }

  // 重新抓取网站图标：后端同步抓取（可能耗时数秒），返回更新后的记录。
  // 抓到新图标时 icon 文件名变化 → structureKey 变化 → 星图自动重建出带新贴图的星球；
  // 没抓到时返回值 icon 不变，界面无变化（结果由调用方 toast 提示）
  const refreshWebsiteIcon = async (websiteId: number): Promise<Website | null> => {
    const index = websites.value.findIndex(site => site.id === websiteId)
    if (index === -1) return null

    // 预览沙盒没有后端：无法真实抓取，直接返回 null 表示没变化
    if (isPreview.value) return null

    const updated = await refreshIconApi(websiteId)
    // await 之后重新按 id 定位：期间数据可能被刷新/删除
    const current = websites.value.find(site => site.id === websiteId)
    if (current) {
      Object.assign(current, {
        icon: updated.icon,
        icon_url: updated.icon_url,
        name: updated.name,
        url: updated.url,
        back_url: updated.back_url,
        description: updated.description,
        sort_order: updated.sort_order,
        category_id: updated.category_id
      })
    }
    return updated as unknown as Website
  }

  // 加载分类数据
  const fetchCategories = async () => {
    // 预览沙盒里是模拟数据：不拉真实数据盖掉它
    if (isPreview.value) return
    isLoading.value = true
    error.value = null
    
    try {
      const data = await getCategoriesApi()
      categories.value = data
    } catch (err) {
      error.value = handleApiError(err)
      console.error('Failed to fetch categories:', err)
    } finally {
      isLoading.value = false
    }
  }

  // 加载网站数据
  const fetchWebsites = async () => {
    // 预览沙盒里是模拟数据：不拉真实数据盖掉它
    if (isPreview.value) return
    isLoading.value = true
    error.value = null
    
    try {
      const data = await getWebsitesApi()
      websites.value = data
    } catch (err) {
      error.value = handleApiError(err)
      console.error('Failed to fetch websites:', err)
    } finally {
      isLoading.value = false
    }
  }

  // 检测单 URL 的连接状态（使用原始 fetch，不携带认证信息）
  const checkUrlConnection = async (url: string, timeout = 3000): Promise<boolean> => {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout)

    try {
      // 使用 HEAD 请求检测（更快）
      // 必须走 rawFetch：探测的是第三方站点，不能注入 Authorization，也不能触发 401 刷新/登出
      await rawFetch(url, {
        method: 'HEAD',
        mode: 'no-cors', // 避免 CORS 问题
        signal: controller.signal,
        cache: 'no-cache'
      })
      return true // no-cors 模式下只要不抛错就算成功
    } catch (err) {
      return false
    } finally {
      clearTimeout(timeoutId)
    }
  }

  // 写入连接状态（每次 await 之后重新定位，避免检测期间数据被刷新/删除）
  const patchConnectionStatus = (websiteId: number, patch: Partial<WebsiteConnectionStatus>) => {
    const index = websites.value.findIndex(w => w.id === websiteId)
    if (index === -1) return

    const target = websites.value[index]
    if (!target.connectionStatus) {
      target.connectionStatus = {
        websiteId,
        urlStatus: ConnectionStatus.UNTESTED,
        backUrlStatus: ConnectionStatus.UNTESTED,
        preferredUrl: null
      }
    }

    Object.assign(target.connectionStatus, patch)
  }

  // 检测网站连接状态
  const checkWebsiteConnection = async (website: Website) => {
    if (!websites.value.some(w => w.id === website.id)) return

    // 初始化状态
    patchConnectionStatus(website.id, { urlStatus: ConnectionStatus.CHECKING })

    // 检测主 URL
    const urlAvailable = await checkUrlConnection(website.url)

    // 如果URL 不可用且有备URL，检测备URL
    if (!urlAvailable && website.back_url) {
      patchConnectionStatus(website.id, { backUrlStatus: ConnectionStatus.CHECKING })
      const backUrlAvailable = await checkUrlConnection(website.back_url)

      if (backUrlAvailable) {
        // 主URL不可用，备用URL可用 蓝灯
        patchConnectionStatus(website.id, {
          urlStatus: ConnectionStatus.BACKUP_AVAILABLE,
          backUrlStatus: ConnectionStatus.AVAILABLE,
          preferredUrl: 'back_url',
          lastChecked: new Date()
        })
      } else {
        // 都不可用  红灯
        patchConnectionStatus(website.id, {
          urlStatus: ConnectionStatus.UNAVAILABLE,
          backUrlStatus: ConnectionStatus.UNAVAILABLE,
          preferredUrl: 'url',
          lastChecked: new Date()
        })
      }
    } else {
      // 主URL可用  绿灯
      patchConnectionStatus(website.id, {
        urlStatus: urlAvailable ? ConnectionStatus.AVAILABLE : ConnectionStatus.UNAVAILABLE,
        backUrlStatus: ConnectionStatus.UNTESTED,
        preferredUrl: 'url',
        lastChecked: new Date()
      })
    }
  }

  // 批量检测所有网站（手动触发，按排序顺序，限制并发）
  const checkAllWebsitesConnection = async () => {
    if (isCheckingConnections.value) return

    //  按 sort_order 排序
    const targets = [...websites.value].sort((a, b) => {
      return (b.sort_order || 0) - (a.sort_order || 0)
    })

    if (targets.length === 0) return

    isCheckingConnections.value = true
    checkProgress.value = { done: 0, total: targets.length }

    try {
      let cursor = 0
      const worker = async () => {
        while (cursor < targets.length) {
          const website = targets[cursor++]
          await checkWebsiteConnection(website)
          checkProgress.value = {
            done: checkProgress.value.done + 1,
            total: targets.length
          }
        }
      }

      const workerCount = Math.min(CHECK_CONCURRENCY, targets.length)
      await Promise.all(Array.from({ length: workerCount }, () => worker()))
    } finally {
      isCheckingConnections.value = false
    }
  }

  // 获取网站的优先访 URL
  const getPreferredUrl = (website: Website): string => {
    if (!website.connectionStatus) {
      return website.url
    }

    const { urlStatus } = website.connectionStatus
    
    // 只有蓝灯（备用可用）时才跳转备用URL
    if (urlStatus === ConnectionStatus.BACKUP_AVAILABLE && website.back_url) {
      return website.back_url
    }
    
    // 其他所有状态都跳转主URL
    return website.url
  }

  // 初始化数据（加载分类和网站）
  // 注意：连接状态不再自动检测，需要用户手动触发 checkAllWebsitesConnection()
  const initData = async () => {
    // 预览沙盒里是模拟数据：不拉真实数据盖掉它，也不读 localStorage 里的分类显隐
    if (isPreview.value) return
    // 先加载可见性设置
    loadCategoryVisibility()

    await Promise.all([
      fetchCategories(),
      fetchWebsites()
    ])
  }

  return {
    websites,
    categories,
    searchQuery,
    isLoading,
    error,
    filteredWebsites,
    websitesByCategory,
    visibleCategories,
    visibleCategoriesWithResults,
    toggleCategory,
    isCategoryCollapsed,
    toggleCategoryVisibility,
    isCategoryHidden,
    addCategory,
    updateCategory,
    deleteCategory,
    addWebsite,
    updateWebsite,
    deleteWebsite,
    recordVisit,
    refreshWebsiteIcon,
    fetchCategories,
    fetchWebsites,
    initData,
    isPreview,
    enterPreview,
    leavePreview,
    isCheckingConnections,
    checkProgress,
    checkWebsiteConnection,
    checkAllWebsitesConnection,
    getPreferredUrl
  }
})

