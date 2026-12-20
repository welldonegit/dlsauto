import { countProductsWithTerm, type DictRowWithId } from './dictionary-auto'
import { normalizeTerm } from './normalize'

/**
 * One-off fix of «Опис стану» (owner 20.12, STAGE_RU_2 step 4): six fuel pumps
 * of the client table 16.12 got the Russian part name with a typo into the uk
 * conditionText («Перевіренний Насос топливный высокого давления (ПНВТ) …»).
 * Only those six SKUs, only when the text still starts with «Перевіренний» →
 * «Перевірений». The ru command never writes uk — this is a separate command.
 * Then the dictionary rows that the typo brought in go — only unpublished, with
 * no translation, and only when the word is gone from the uk texts of products.
 */
export const FIX_1220 = {
  skus: ['REX01-0024', 'L205-0088', 'ND40-0129', 'GC99-0084', 'HLX05-0044', 'TRG02-0030'],
  prefix: 'Перевіренний',
  to: 'Перевірений',
  terms: ['высокого', 'давления', 'топливный', 'перевіренний'],
} as const

export type ConditionDoc = { id: number; sku?: string | null; conditionText?: string | null }
export type ConditionChange = { id: number; sku: string; from: string; to: string }

export function planConditionFix(products: ConditionDoc[]): {
  changes: ConditionChange[]
  skipped: { sku: string; reason: string }[]
} {
  const bySku = new Map(products.map((p) => [p.sku ?? '', p]))
  const changes: ConditionChange[] = []
  const skipped: { sku: string; reason: string }[] = []
  for (const sku of FIX_1220.skus) {
    const p = bySku.get(sku)
    if (!p) {
      skipped.push({ sku, reason: 'товар не найден' })
      continue
    }
    const now = p.conditionText ?? ''
    if (!now.startsWith(FIX_1220.prefix)) {
      skipped.push({
        sku,
        reason: `текст не начинается с «${FIX_1220.prefix}»: «${now.slice(0, 60)}»`,
      })
      continue
    }
    changes.push({ id: p.id, sku, from: now, to: FIX_1220.to })
  }
  return { changes, skipped }
}

export function planDictionaryRemoval(
  rows: DictRowWithId[],
  index: string[],
): { remove: DictRowWithId[]; skipped: { term: string; reason: string }[] } {
  const byTerm = new Map(rows.map((r) => [normalizeTerm(r.term ?? ''), r]))
  const remove: DictRowWithId[] = []
  const skipped: { term: string; reason: string }[] = []
  for (const term of FIX_1220.terms) {
    const r = byTerm.get(normalizeTerm(term))
    if (!r) skipped.push({ term, reason: 'записи нет в словаре' })
    else if (r.published) skipped.push({ term, reason: 'запись опубликована' })
    else if (r.replacement?.trim())
      skipped.push({ term, reason: `есть перевод «${r.replacement}»` })
    else {
      const n = countProductsWithTerm(index, term)
      if (n) skipped.push({ term, reason: `слово ещё в uk-текстах ${n} товаров` })
      else remove.push(r)
    }
  }
  return { remove, skipped }
}
