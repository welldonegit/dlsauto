import type { Category, Product } from '@/payload-types'

/**
 * ru display of «Характеристики категорії» values (STAGE_RU_4, owner 21.12).
 * A product's ru `specValues.value` is a copy of uk (ru-auto copies it), while the
 * category template already has ru labels for its select options (STAGE_RU_2).
 * At display time a value that equals a uk option of the same field (by key) is
 * shown as the ru label of that option — the row id pairs uk and ru. Data is not
 * changed; anything that matches no option (text, numbers, codes) stays as is.
 * Multi-choice values joined with «|» are mapped part by part.
 */

type SpecTemplate = NonNullable<Category['specTemplate']>

/** categoryId → field key → normalized uk option → ru option. */
export type SpecValueTable = Map<number, Map<string, Map<string, string>>>

const norm = (s: string) => s.trim().toLowerCase()

export function buildSpecValueTable(
  ukCategories: Pick<Category, 'id' | 'specTemplate'>[],
  ruCategories: Pick<Category, 'id' | 'specTemplate'>[],
): SpecValueTable {
  const ruById = new Map(ruCategories.map((c) => [c.id, c.specTemplate ?? []]))
  const table: SpecValueTable = new Map()
  for (const cat of ukCategories) {
    const ruTemplate: SpecTemplate = ruById.get(cat.id) ?? []
    const fields = new Map<string, Map<string, string>>()
    for (const field of cat.specTemplate ?? []) {
      if (field.type !== 'select' || !field.key) continue
      const ruField =
        ruTemplate.find((f) => f.id === field.id) ?? ruTemplate.find((f) => f.key === field.key)
      const ruOptions = new Map((ruField?.options ?? []).map((o) => [o.id, o.value]))
      const pairs = new Map<string, string>()
      for (const opt of field.options ?? []) {
        const ru = opt.id ? ruOptions.get(opt.id) : undefined
        if (opt.value && ru && ru.trim() && norm(ru) !== norm(opt.value))
          pairs.set(norm(opt.value), ru)
      }
      if (pairs.size) fields.set(field.key, pairs)
    }
    if (fields.size) table.set(cat.id, fields)
  }
  return table
}

function mapValue(value: string, pairs: Map<string, string>): string {
  if (value.includes('|'))
    return value
      .split('|')
      .map((part) => pairs.get(norm(part)) ?? part)
      .join('|')
  return pairs.get(norm(value)) ?? value
}

/** The product's specValues with select values shown in ru; same array when nothing maps. */
export function localizeSpecValues(
  p: Pick<Product, 'specValues' | 'category'>,
  table: SpecValueTable | undefined,
): Product['specValues'] {
  const rows = p.specValues
  if (!table || !rows?.length || p.category == null) return rows
  const catId = typeof p.category === 'object' ? p.category.id : p.category
  const fields = table.get(catId)
  if (!fields) return rows
  let changed = false
  const out = rows.map((row) => {
    const pairs = row.key ? fields.get(row.key) : undefined
    if (!pairs || !row.value) return row
    const value = mapValue(row.value, pairs)
    if (value === row.value) return row
    changed = true
    return { ...row, value }
  })
  return changed ? out : rows
}
