import { describe, it, expect } from 'vitest'
import { matchTargets, highlightParts, type SearchTarget } from '../search'

const DAY = 86_400_000
const NOW = 1_700_000_000_000

type PlanetTarget = Extract<SearchTarget, { kind: 'planet' }>
type ClusterTarget = Extract<SearchTarget, { kind: 'cluster' }>

const planet = (id: number, name: string, over: Partial<PlanetTarget> = {}): SearchTarget => ({
  kind: 'planet',
  id,
  name,
  url: '',
  clusterId: 1,
  clusterName: '开发',
  heat: 1,
  heatAt: null,
  hiddenCluster: false,
  ...over,
})

const cluster = (id: number, name: string, over: Partial<ClusterTarget> = {}): SearchTarget => ({
  kind: 'cluster',
  id,
  name,
  planetCount: 3,
  heat: 1,
  hiddenCluster: false,
  ...over,
})

const names = (rows: ReturnType<typeof matchTargets>) => rows.map(r => r.target.name)
const kinds = (rows: ReturnType<typeof matchTargets>) => rows.map(r => r.matchKind)

describe('matchTargets', () => {
  it('空查询与纯空白返回空数组', () => {
    const planets = [planet(1, 'GitHub')]
    expect(matchTargets('', planets, [], NOW)).toEqual([])
    expect(matchTargets('   ', planets, [], NOW)).toEqual([])
    expect(matchTargets('\t\n ', planets, [], NOW)).toEqual([])
  })

  it('星球名以关键词开头排最前：git → GitHub 在 GitLab 前（同组同分按名称字典序）', () => {
    const planets = [
      planet(1, 'GitLab', { heat: 10 }),
      planet(2, 'GitHub', { heat: 10 }),
      // 名字只是包含：热度再高也排在名字前缀之后
      planet(3, 'DockerGit', { heat: 999 }),
      // 只有网址命中：排在最后
      planet(4, 'Example', { url: 'https://git.example.com/', heat: 9999 }),
    ]
    const rows = matchTargets('git', planets, [], NOW)
    expect(names(rows)).toEqual(['GitHub', 'GitLab', 'DockerGit', 'Example'])
    expect(kinds(rows)).toEqual(['namePrefix', 'namePrefix', 'nameIncludes', 'urlIncludes'])
  })

  it('名称包含次之、网址包含再次之', () => {
    // 查询 b：豆瓣的名字包含 b（不在开头），CSDN 只在网址路径里命中
    const planets = [
      planet(1, 'CSDN', { url: 'https://example.com/blog', heat: 5 }),
      planet(2, 'Douban', { url: 'https://douban.com', heat: 5 }),
    ]
    const rows = matchTargets('b', planets, [], NOW)
    expect(names(rows)).toEqual(['Douban', 'CSDN'])
    expect(kinds(rows)).toEqual(['nameIncludes', 'urlIncludes'])
  })

  it('同组同分按折算热度降序：折算后更高的在前，即使原热度更低', () => {
    const planets = [
      planet(1, 'OnePiece', { heat: 5, heatAt: NOW - 30 * DAY }), // 折算后 2.5
      planet(2, 'TwoPiece', { heat: 4, heatAt: NOW }), // 折算后 4：原热度更低但更新
    ]
    const rows = matchTargets('piece', planets, [], NOW)
    expect(names(rows)).toEqual(['TwoPiece', 'OnePiece'])
    expect(rows.map(r => r.score)).toEqual([4, 2.5])
  })

  it('星团名匹配产生 kind: cluster 行且排在星球行之后（星团热度再高也在后）', () => {
    const planets = [planet(1, 'DevDocs', { heat: 1 })]
    const clusters = [cluster(9, 'DevTools', { planetCount: 5, heat: 9999 })]
    const rows = matchTargets('dev', planets, clusters, NOW)
    expect(rows).toHaveLength(2)
    expect(rows[0].target.kind).toBe('planet')
    expect(rows[0].matchKind).toBe('namePrefix')
    expect(rows[0].label).toBe('DevDocs')
    expect(rows[0].sublabel).toBe('开发')
    expect(rows[1].target.kind).toBe('cluster')
    expect(rows[1].matchKind).toBe('cluster')
    expect(rows[1].label).toBe('DevTools')
    expect(rows[1].sublabel).toBe('5 颗星球')
  })

  it('网址取主机名与路径匹配：路径命中、主机命中、query 串与协议头不参与；解析失败退化用整个字符串', () => {
    const planets = [
      planet(1, 'Example', { url: 'https://example.com/a/b?q=1' }),
      planet(2, 'Fallback', { url: 'example.com/gitpage' }), // 没有 scheme，URL 解析失败
    ]
    expect(names(matchTargets('a/b', planets, [], NOW))).toEqual(['Example'])
    expect(kinds(matchTargets('a/b', planets, [], NOW))).toEqual(['urlIncludes'])
    // 主机名参与匹配；两个都命中且同组同分，按名称字典序 Example 在前
    expect(names(matchTargets('example.com', planets, [], NOW))).toEqual(['Example', 'Fallback'])
    expect(kinds(matchTargets('example.com', planets, [], NOW))).toEqual(['urlIncludes', 'urlIncludes'])
    // query 串与协议头不参与匹配
    expect(matchTargets('q=1', planets, [], NOW)).toEqual([])
    expect(matchTargets('https://', planets, [], NOW)).toEqual([])
    // 解析失败的网址退化用整个字符串匹配
    expect(names(matchTargets('gitpage', planets, [], NOW))).toEqual(['Fallback'])
  })

  it('大小写不敏感：GITHUB 命中 GitHub，网址也按小写匹配', () => {
    const planets = [planet(1, 'GitHub', { url: 'https://GitHub.com' })]
    expect(kinds(matchTargets('GITHUB', planets, [], NOW))).toEqual(['namePrefix'])
    expect(kinds(matchTargets('HUB', planets, [], NOW))).toEqual(['nameIncludes'])
    expect(kinds(matchTargets('GITHUB.COM', planets, [], NOW))).toEqual(['urlIncludes'])
  })
})

describe('highlightParts', () => {
  it('命中时切开，命中段 hit 为 true（GitHub / hub）', () => {
    expect(highlightParts('GitHub', 'hub')).toEqual([
      { text: 'Git', hit: false },
      { text: 'Hub', hit: true }, // 命中段保留原文大小写（控制者 2026-12-13 裁定；计划用例 8 原写成小写查询词，已更正）
    ])
  })
  it('没命中返回单个未命中片段', () => {
    expect(highlightParts('GitHub', 'xyz')).toEqual([{ text: 'GitHub', hit: false }])
  })
  it('空查询返回单个未命中片段', () => {
    expect(highlightParts('GitHub', '')).toEqual([{ text: 'GitHub', hit: false }])
    expect(highlightParts('GitHub', '   ')).toEqual([{ text: 'GitHub', hit: false }])
  })
  it('大小写不敏感：HUB 也能切开，命中段保留原文', () => {
    expect(highlightParts('GitHub', 'HUB')).toEqual([
      { text: 'Git', hit: false },
      { text: 'Hub', hit: true }, // 命中段保留原文大小写（控制者 2026-12-13 裁定；计划用例 8 原写成小写查询词，已更正）
    ])
  })
  it('多次出现只在首次出现处切一刀', () => {
    expect(highlightParts('abab', 'b')).toEqual([
      { text: 'a', hit: false },
      { text: 'b', hit: true },
      { text: 'ab', hit: false },
    ])
  })
  it('命中在开头时不产生空片段（命中段保留原文，前后段保留原文）', () => {
    expect(highlightParts('GitHub', 'git')).toEqual([
      { text: 'Git', hit: true },
      { text: 'Hub', hit: false },
    ])
  })
})
