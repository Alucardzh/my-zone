// 搜索匹配纯函数：把查询词与星球/星团目标做匹配、排序，并把名字切成高亮片段。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

import { decayHeat } from './heat'

/** 星团行的副标题：星团名下面那行小字 */
function clusterSublabel(planetCount: number): string {
  return `${planetCount} 颗星球`
}

/** 搜索结果里的一个目标：星球带网址与所属星团，星团带星球数 */
export type SearchTarget =
  | {
      kind: 'planet'
      id: number
      name: string
      url: string
      clusterId: number
      clusterName: string
      heat: number
      heatAt: number | null
      hiddenCluster: boolean
    }
  | {
      kind: 'cluster'
      id: number
      name: string
      planetCount: number
      heat: number
      hiddenCluster: boolean
    }

/** 一行搜索结果：列表层按 label / sublabel 渲染、按 matchKind 决定角标样式 */
export type SearchResult = {
  target: SearchTarget
  label: string
  sublabel: string
  score: number
  matchKind: 'namePrefix' | 'nameIncludes' | 'urlIncludes' | 'cluster'
}

// 匹配档位从高到低：名字开头 > 名字包含 > 网址包含 > 星团名。
// 只用于排序分组，不参与任何数值计算——同组内一律按折算热度比。
// 新增 matchKind 档位时必须同步这张表：排序靠 indexOf，漏了的话新档返回 −1、会静默排到最前。
const MATCH_KIND_ORDER: SearchResult['matchKind'][] = ['namePrefix', 'nameIncludes', 'urlIncludes', 'cluster']

/**
 * 星球的匹配文本：主机名与路径（不含 query 串——它只是参数不是站点本身）。
 * URL 解析失败时退化用整个字符串（允许用户存不带 scheme 的网址）。
 */
function planetUrlText(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.host}${parsed.pathname}`
  } catch {
    return url
  }
}

/**
 * 匹配查询词与星球/星团目标并排序。
 *
 * - 查询词先 trim + 转小写；空查询返回空数组（调用方据此恢复原状）。
 * - 排序：先按匹配档位（星球名开头 > 星球名包含 > 网址包含 > 星团行），
 *   同档位按折算热度降序，再同分按名称字典序升序；
 *   星团行整体排在星球行之后（档位表里 cluster 在最后）。
 * - 返回行数不做限制，列表层负责截断。
 */
export function matchTargets(
  query: string,
  planets: SearchTarget[],
  clusters: SearchTarget[],
  now: number,
): SearchResult[] {
  const q = query.trim().toLowerCase()
  if (q === '') {
    return []
  }

  const rows: SearchResult[] = []

  for (const target of planets) {
    if (target.kind !== 'planet') continue // 星球列表只收星球目标，混入的星团跳过
    const lowerName = target.name.toLowerCase()
    if (lowerName.startsWith(q)) {
      rows.push({ target, label: target.name, sublabel: target.clusterName, score: decayHeat(target.heat, target.heatAt, now), matchKind: 'namePrefix' })
    } else if (lowerName.includes(q)) {
      rows.push({ target, label: target.name, sublabel: target.clusterName, score: decayHeat(target.heat, target.heatAt, now), matchKind: 'nameIncludes' })
    } else if (planetUrlText(target.url).toLowerCase().includes(q)) {
      rows.push({ target, label: target.name, sublabel: target.clusterName, score: decayHeat(target.heat, target.heatAt, now), matchKind: 'urlIncludes' })
    }
  }

  for (const target of clusters) {
    if (target.kind !== 'cluster') continue // 星团列表只收星团目标
    if (target.name.toLowerCase().includes(q)) {
      rows.push({ target, label: target.name, sublabel: clusterSublabel(target.planetCount), score: decayHeat(target.heat, null, now), matchKind: 'cluster' })
    }
  }

  // 三级排序：档位 → 折算热度 → 名称字典序（都用稳定比较，不引入权重魔数）
  return rows.sort((a, b) => {
    const kindDelta = MATCH_KIND_ORDER.indexOf(a.matchKind) - MATCH_KIND_ORDER.indexOf(b.matchKind)
    if (kindDelta !== 0) return kindDelta
    if (a.score !== b.score) return b.score - a.score
    return a.label.localeCompare(b.label)
  })
}

/**
 * 把 label 按查询词切成高亮片段：命中段 hit 为 true、文本保留 label 的原文（大小写不变），
 * 前后段原样保留；大小写不敏感，只在首次出现处切一刀；没命中（含空查询）返回单个 hit: false 片段。
 */
export function highlightParts(label: string, query: string): Array<{ text: string; hit: boolean }> {
  const q = query.trim().toLowerCase()
  const index = q === '' ? -1 : label.toLowerCase().indexOf(q)
  if (index === -1) {
    return [{ text: label, hit: false }]
  }
  const parts: Array<{ text: string; hit: boolean }> = []
  if (index > 0) {
    parts.push({ text: label.slice(0, index), hit: false })
  }
  parts.push({ text: label.slice(index, index + q.length), hit: true })
  if (index + q.length < label.length) {
    parts.push({ text: label.slice(index + q.length), hit: false })
  }
  return parts
}
