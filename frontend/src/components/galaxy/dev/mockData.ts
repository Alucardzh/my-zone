// 开发预览用的星图模拟数据（仅在开发环境的 /dev/starmap 预览页通过动态 import 加载，
// 不允许进入生产包；所有生成规则都是确定性的，不使用 Math.random）
import { ConnectionStatus, type Category, type Website } from '@/types'

// 模拟分类名单（20 个，与 full 变体的分类一一对应）
const MOCK_CATEGORY_NAMES = [
  '开发工具',
  '设计创意',
  '影音娱乐',
  '学习教育',
  '社交社区',
  '新闻资讯',
  '效率办公',
  '云存储',
  '前端框架',
  'AI 工具',
  '阅读写作',
  '电子商务',
  '金融理财',
  '旅行出行',
  '生活服务',
  '游戏电竞',
  '硬件数码',
  '安全隐私',
  '运维监控',
  '其他收藏'
]

// 模拟星球名单（按全局序号循环取用）。
// 最后一个元素必须是这串超长名称且唯一存在：Task 13 / 14 用它检查标注截断，
// 生产包裁剪验证也靠 grep 这个字符串，改任何一个字都会破坏验证。
const MOCK_WEBSITE_NAMES = [
  'GitHub',
  'Stack Overflow',
  'MDN 文档',
  'Bilibili',
  '知乎',
  '掘金',
  'V2EX',
  '少数派',
  '豆瓣',
  '微博',
  '网易云音乐',
  'YouTube',
  'Wikipedia',
  'npm',
  'Figma',
  'Notion',
  'Telegram',
  '酷安',
  '小众软件',
  '仅用于开发预览的超长星球名称用来检查标注截断是否正常工作'
]

// full 变体下每个分类的星球数量（20 个分类，合计 150 颗星球）
const MOCK_CATEGORY_COUNTS = [20, 23, 2, 2, 2, 2, 16, 12, 20, 2, 2, 4, 14, 2, 2, 4, 12, 5, 2, 2]

// 连接状态按全局序号循环使用
const MOCK_STATUS_CYCLE: ConnectionStatus[] = [
  ConnectionStatus.UNTESTED,
  ConnectionStatus.CHECKING,
  ConnectionStatus.AVAILABLE,
  ConnectionStatus.BACKUP_AVAILABLE,
  ConnectionStatus.UNAVAILABLE
]

// 按同一套规则构造一颗模拟星球（i 为全局序号，从 0 起）
const buildMockWebsite = (i: number, categoryId: number): Website => {
  const id = i + 1
  return {
    id,
    name: MOCK_WEBSITE_NAMES[i % MOCK_WEBSITE_NAMES.length],
    url: `https://example.com/site-${id}`,
    category_id: categoryId,
    sort_order: 0,
    heat: (i * 37) % 29,
    heat_at: new Date(Date.now() - ((i * 11) % 45) * 86_400_000).toISOString(),
    connectionStatus: {
      websiteId: id,
      urlStatus: MOCK_STATUS_CYCLE[i % MOCK_STATUS_CYCLE.length],
      backUrlStatus: ConnectionStatus.UNTESTED,
      preferredUrl: 'url',
      lastChecked: new Date()
    }
  }
}

// 构造一个模拟分类（id 从 1 起）
const buildMockCategory = (id: number): Category => ({
  id,
  name: MOCK_CATEGORY_NAMES[id - 1],
  icon: 'bookmark',
  sort_order: 20 - id
})

// 构造指定变体的模拟数据：full=20 个分类 150 颗星球、small=1 分类 1 星球、empty=全空
export const buildMockData = (
  variant: 'full' | 'small' | 'empty'
): { categories: Category[]; websites: Website[] } => {
  if (variant === 'empty') {
    return { categories: [], websites: [] }
  }

  if (variant === 'small') {
    return {
      categories: [buildMockCategory(1)],
      websites: [buildMockWebsite(0, 1)]
    }
  }

  const categories: Category[] = []
  const websites: Website[] = []
  let i = 0 // 全局序号，跨分类连续编号

  MOCK_CATEGORY_COUNTS.forEach((count, index) => {
    const categoryId = index + 1
    categories.push(buildMockCategory(categoryId))
    for (let n = 0; n < count; n++) {
      websites.push(buildMockWebsite(i, categoryId))
      i++
    }
  })

  return { categories, websites }
}

// 从 URL 的 ?mock= 参数读取预览变体：仅 small / empty 原样返回，其余（含缺省）都是 full
export const mockVariantFromLocation = (): 'full' | 'small' | 'empty' => {
  const variant = new URLSearchParams(window.location.search).get('mock')
  if (variant === 'small' || variant === 'empty') {
    return variant
  }
  return 'full'
}
