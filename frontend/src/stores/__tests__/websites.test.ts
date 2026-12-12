import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// api/common.ts 在模块顶层就访问 window（保存原始 fetch、接管 window.fetch），node 里导入不了。
// 这里把它换成三个导出的最小替身：本文件测的是 store 的预览沙盒与上报失败那条路径，
// 请求发没发出去由下面替换掉的 globalThis.fetch 记录，不经过真实的请求封装
vi.mock('@/api/common', () => ({
  getAuthHeaders: () => ({}),
  handleApiError: (error: unknown) => (error instanceof Error ? error.message : '发生未知错误'),
  rawFetch: async () => {
    throw new Error('本文件不该发原始请求')
  }
}))

import { useWebsitesStore } from '@/stores/websites'
import { heatAfterClick, parseHeatAt } from '@/components/galaxy/core/heat'
import { ConnectionStatus, type Category, type Website } from '@/types'

/** 记录下来的请求：地址与方法 */
const requests: Array<{ url: string; method: string }> = []
/** fetch 替身的应答：默认回一个空的 200，单个用例可以改它来模拟成功或失败 */
let reply: () => Response = () => new Response('[]', { status: 200 })

beforeEach(() => {
  setActivePinia(createPinia())
  requests.length = 0
  reply = () => new Response('[]', { status: 200 })
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), method: init?.method ?? 'GET' })
      return reply()
    }
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// 与 dev/mockData.ts 同一个基数：模拟数据的 id 从它起
const MOCK_ID_BASE = 1_000_000_000

const category = (id: number, name: string): Category => ({ id, name, icon: 'bookmark', sort_order: 0 })

const website = (id: number, categoryId: number, name: string): Website => ({
  id,
  name,
  url: `https://example.com/site-${id}`,
  category_id: categoryId,
  sort_order: 0,
  heat: 0,
  heat_at: null
})

describe('正常状态：写动作走接口', () => {
  it('addWebsite 发一个 POST，接口返回的记录进 store', async () => {
    const store = useWebsitesStore()
    reply = () =>
      new Response(JSON.stringify({ id: 99, name: 'C', url: 'https://example.com/c', category_id: 1, sort_order: 0 }), {
        status: 200
      })

    const created = await store.addWebsite({ name: 'C', url: 'https://example.com/c', category_id: 1, sort_order: 0 })

    expect(requests).toEqual([{ url: '/api/websites/', method: 'POST' }])
    expect(created.id).toBe(99)
    expect(store.websites.map(site => site.id)).toEqual([99])
  })

  it('recordVisit 发一次 POST，用接口返回的热度覆盖本地的乐观值', async () => {
    const store = useWebsitesStore()
    store.websites = [website(7, 1, 'A')]
    reply = () => new Response(JSON.stringify({ id: 7, heat: 42 }), { status: 200 })

    await store.recordVisit(7)

    expect(requests).toEqual([{ url: '/api/websites/7/visit', method: 'POST' }])
    expect(store.websites[0].heat).toBe(42)
  })

  it('recordVisit 的请求失败：不抛出，本地的乐观热度保留，只留一条 console.warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = useWebsitesStore()
    const heatAt = new Date().toISOString()
    store.websites = [{ ...website(7, 1, 'A'), heat: 10, heat_at: heatAt }]
    reply = () => new Response(JSON.stringify({ detail: '上报访问失败' }), { status: 500 })

    await expect(store.recordVisit(7)).resolves.toBeUndefined()

    expect(requests).toEqual([{ url: '/api/websites/7/visit', method: 'POST' }])
    expect(warn).toHaveBeenCalledTimes(1)
    const after = store.websites[0]
    // 乐观值 = 旧热度按半衰期折算 + 1；请求失败后没有被改回去
    expect(after.heat).toBeCloseTo(heatAfterClick(10, parseHeatAt(heatAt), Date.parse(after.heat_at!)), 10)
    expect(after.heat).toBeGreaterThan(10)
  })
})

describe('预览沙盒', () => {
  it('预览状态下七个写动作都不发请求，只改本地状态；返回值的形状与正常路径一致', async () => {
    const store = useWebsitesStore()
    const dev = category(MOCK_ID_BASE, '开发工具')
    const life = category(MOCK_ID_BASE + 1, '生活服务')
    const a = website(MOCK_ID_BASE, dev.id, 'A')
    const b: Website = {
      ...website(MOCK_ID_BASE + 1, dev.id, 'B'),
      icon: 'b.png',
      description: '旧备注',
      connectionStatus: {
        websiteId: MOCK_ID_BASE + 1,
        urlStatus: ConnectionStatus.AVAILABLE,
        backUrlStatus: ConnectionStatus.UNTESTED,
        preferredUrl: 'url',
        lastChecked: new Date()
      }
    }
    store.enterPreview([dev, life], [a, b])
    expect(store.isPreview).toBe(true)

    // 新增分类：id 接在现有最大的 id 后面
    const added = await store.addCategory({ name: '新分类', icon: 'star', description: '', sort_order: 0 })
    expect(added.id).toBe(MOCK_ID_BASE + 2)
    expect(store.categories.map(item => item.id)).toEqual([MOCK_ID_BASE, MOCK_ID_BASE + 1, MOCK_ID_BASE + 2])

    // 改分类：返回改完的对象，本地同步
    const renamed = await store.updateCategory(dev.id, { name: '开发' })
    expect(renamed).toMatchObject({ id: dev.id, name: '开发', icon: 'bookmark' })
    expect(store.categories[0].name).toBe('开发')

    // 新增网站：id 再往后排，热度从 0 起
    const created = await store.addWebsite({
      name: 'C',
      url: 'https://example.com/c',
      category_id: dev.id,
      sort_order: 0
    })
    expect(created.id).toBe(MOCK_ID_BASE + 3)
    expect(created).toMatchObject({
      name: 'C',
      url: 'https://example.com/c',
      category_id: dev.id,
      sort_order: 0,
      heat: 0,
      heat_at: null
    })
    expect(store.websites.map(site => site.id)).toEqual([MOCK_ID_BASE, MOCK_ID_BASE + 1, MOCK_ID_BASE + 3])

    // 改网站：改名字、换星团，备注清空；没给的图标保持原样；链接变了，旧的连接状态作废
    const moved = await store.updateWebsite(b.id, {
      name: 'B2',
      url: 'https://example.com/b2',
      category_id: life.id,
      sort_order: 30,
      description: null
    })
    expect(moved).toMatchObject({
      id: b.id,
      name: 'B2',
      url: 'https://example.com/b2',
      category_id: life.id,
      sort_order: 30,
      icon: 'b.png',
      description: null
    })
    const local = store.websites[1]
    expect(local.category_id).toBe(life.id)
    expect(local.icon).toBe('b.png')
    expect(local.description).toBeNull()
    expect(local.connectionStatus).toBeUndefined()

    // 上报访问：只留本地的乐观热度（0 → 1）
    await store.recordVisit(a.id)
    expect(store.websites[0].heat).toBeCloseTo(1, 6)

    // 删除网站
    await store.deleteWebsite(a.id)
    expect(store.websites.map(site => site.id)).toEqual([b.id, created.id])
    // 删除分类：连带删掉它下面的网站
    await store.deleteCategory(life.id)
    expect(store.categories.map(item => item.id)).toEqual([dev.id, added.id])
    expect(store.websites.map(site => site.id)).toEqual([created.id])

    expect(requests).toEqual([])
  })

  it('预览状态下 fetchCategories / fetchWebsites / initData 直接返回，真实数据不会盖掉模拟数据', async () => {
    const store = useWebsitesStore()
    const mock = [category(MOCK_ID_BASE, '开发工具')]
    const sites = [website(MOCK_ID_BASE, MOCK_ID_BASE, 'A')]
    store.enterPreview(mock, sites)

    await store.fetchCategories()
    await store.fetchWebsites()
    await store.initData()

    expect(requests).toEqual([])
    expect(store.categories).toEqual(mock)
    expect(store.websites).toEqual(sites)
  })

  it('预览里切换分类显隐不写 localStorage；离开预览后按 localStorage 读回真实隐藏的分类，模拟数据清空', () => {
    // 内存版的 localStorage：只实现 store 用到的三项
    const entries = new Map<string, string>([['hiddenCategories', JSON.stringify([3])]])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key)
    })
    const mock = category(MOCK_ID_BASE, '开发工具')
    const store = useWebsitesStore()
    store.enterPreview([mock], [website(MOCK_ID_BASE, mock.id, 'A')])

    store.toggleCategoryVisibility(mock.id)
    expect(store.isCategoryHidden(mock.id)).toBe(true)
    expect(entries.get('hiddenCategories')).toBe(JSON.stringify([3]))

    store.leavePreview()
    expect(store.isPreview).toBe(false)
    expect(store.isCategoryHidden(mock.id)).toBe(false)
    expect(store.isCategoryHidden(3)).toBe(true)
    expect(store.categories).toEqual([])
    expect(store.websites).toEqual([])
  })
})
