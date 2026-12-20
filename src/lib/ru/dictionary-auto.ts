import { normalizeTerm } from './normalize'
import type { DictRow } from './translate'

/**
 * «Словник перекладу» upkeep by the worker job «ru-auto» (STAGE_RU_1, owner
 * 20.12): unknown words are added with no translation and unpublished, no
 * repeats; «Кількість товарів» of unpublished rows follows the products.
 */

const CYR_WORD = /[\p{L}\p{N}]+(?:['’ʼ`/-][\p{L}\p{N}]+)*/gu

/**
 * The searchable form of one product: its Cyrillic words, normalized, each text
 * (name, condition, a spec label / value) as its own segment so a phrase never
 * spans two fields.
 */
export function productTermIndex(texts: (string | null | undefined)[]): string {
  const segs = texts.map((t) => {
    const words: string[] = []
    for (const m of (t ?? '').matchAll(CYR_WORD)) words.push(normalizeTerm(m[0]))
    return ' ' + words.join(' ') + ' '
  })
  return segs.join('|')
}

export function countProductsWithTerm(index: string[], term: string): number {
  const needle = ' ' + normalizeTerm(term) + ' '
  let n = 0
  for (const s of index) if (s.includes(needle)) n++
  return n
}

export type DictRowWithId = DictRow & { id: number; productCount?: number | null }

export type DictionaryUpkeep = {
  create: { term: string; productCount: number }[]
  recount: { id: number; productCount: number }[]
}

export function planDictionaryUpkeep(
  missing: Map<string, number>,
  rows: DictRowWithId[],
  index: string[],
): DictionaryUpkeep {
  const have = new Set(rows.map((r) => normalizeTerm(r.term ?? '')))
  const create = [...missing.entries()]
    .filter(([w]) => w && !have.has(normalizeTerm(w)))
    .map(([term, productCount]) => ({ term: normalizeTerm(term), productCount }))
  const recount: { id: number; productCount: number }[] = []
  for (const r of rows) {
    if (r.published) continue
    const n = countProductsWithTerm(index, r.term ?? '')
    if ((r.productCount ?? null) !== n) recount.push({ id: r.id, productCount: n })
  }
  return { create, recount }
}
