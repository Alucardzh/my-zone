import { describe, it, expect } from 'vitest'
import { buildMockData } from '../mockData'

// 与 mockData.ts 同一个基数：模拟数据的 id 从它起
const MOCK_ID_BASE = 1_000_000_000

type Variant = 'full' | 'small' | 'empty'
const VARIANTS: Variant[] = ['full', 'small', 'empty']

describe('buildMockData（开发预览的模拟数据）', () => {
  it.each(VARIANTS)('%s：每颗星球的 category_id 都是某个分类的 id', variant => {
    const { categories, websites } = buildMockData(variant)
    const categoryIds = new Set(categories.map(category => category.id))
    // 星图只收 category_id 对得上分类的星球（GalaxyView 的 buildSceneData），对不上的一颗都不会出现在预览页上
    const orphans = websites
      .filter(site => site.category_id === undefined || !categoryIds.has(site.category_id))
      .map(site => ({ id: site.id, category_id: site.category_id }))
    expect(orphans).toEqual([])
  })

  it.each([
    ['full', 20, 150],
    ['small', 1, 1],
    ['empty', 0, 0]
  ] as const)('%s：%i 个分类、%i 颗星球', (variant, categoryCount, websiteCount) => {
    const { categories, websites } = buildMockData(variant)
    expect(categories).toHaveLength(categoryCount)
    expect(websites).toHaveLength(websiteCount)
  })

  it.each(VARIANTS)('%s：id 都不小于基数，分类之间、星球之间互不重复', variant => {
    const { categories, websites } = buildMockData(variant)
    for (const category of categories) expect(category.id).toBeGreaterThanOrEqual(MOCK_ID_BASE)
    for (const site of websites) expect(site.id).toBeGreaterThanOrEqual(MOCK_ID_BASE)
    // 只在同一种类之内比：分类与网站是两张表，id 各自从基数起，数值上有重叠（真实数据也是各自从 1 起）
    expect(new Set(categories.map(category => category.id)).size).toBe(categories.length)
    expect(new Set(websites.map(site => site.id)).size).toBe(websites.length)
  })
})
