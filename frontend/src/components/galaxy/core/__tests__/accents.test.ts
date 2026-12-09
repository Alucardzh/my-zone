import { it, expect } from 'vitest'
import { ACCENTS, accentForCategory } from '../../accents'

it('accentForCategory：同一个 id 两次取色相同', () => {
  expect(accentForCategory(42)).toBe(accentForCategory(42))
})

it('accentForCategory：id 1–200 的结果都在 ACCENTS 里', () => {
  for (let id = 1; id <= 200; id++) expect(ACCENTS).toContain(accentForCategory(id))
})

it('accentForCategory：id 1–200 覆盖全部 8 种颜色', () => {
  const used = new Set<number>()
  for (let id = 1; id <= 200; id++) used.add(ACCENTS.indexOf(accentForCategory(id)))
  expect([...used].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
})
