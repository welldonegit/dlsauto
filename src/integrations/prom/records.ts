/**
 * Import records from a Prom export (STAGE_IMPORT, CATALOG_PLAN §14, Р57–Р61):
 * one typed record per export row — type / position from the markup (or, for a
 * listing the markup does not know, from the caller's fallback), model from the
 * Prom group + years (Р60), availability (Р57/Р58), OEM without shared codes
 * (Р47), review reasons. Shared by `import:prom` and `prom:sync` so a listing is
 * turned into a product the same way by both.
 */
import { normalizeOem } from '@/lib/rules'
import type { Position } from '@/lib/rules/position'

import { resolveAvailability } from './availability'
import { cleanDescriptionLines } from './description'
import { resolveModel, type ModelLite } from './model'
import {
  buildCodeTypeIndex,
  charValue,
  oemCandidates,
  parseExportRow,
  parseMarkupRow,
  positionFromLabel,
  type ExportRow,
  type MarkupRow,
} from './parse'
import { productSlug } from './slug'
import { countCodes, resolveSku } from './sku'

// Characteristics mapped to dedicated fields or already represented elsewhere —
// kept out of the free-form specs[] («Додатково»).
const CHAR_SKIP = new Set([
  'Сумісність з маркою',
  'Сумісність з моделлю',
  'Код запчастини',
  'Стан',
  'Тип запчастини',
])

export type ImportRecord = {
  promId: string
  sku: string
  skuReason: string
  oldKod: string
  nameUk: string
  nameRu: string
  slug: string
  partTypeName: string
  position: string | null
  modelSlug: string | null
  alsoFitsSlugs: string[]
  descUk: string[]
  descRu: string[]
  conditionText: string
  isOriginal: 'original' | 'analog' | null
  price: number
  quantity: number
  baseStatus: 'in_stock' | 'sold'
  searchUk: string
  searchRu: string
  specs: { label: string; value: string }[]
  oem: string[]
  images: string[]
  needsReview: boolean
  reasons: string[]
  location: string
}

export type SkippedRow = { promId: string; name: string; reason: string }

/**
 * Type of a listing the markup does not know (`prom:sync`, new listings): the
 * part-type name and position, or null when the type is not recognized.
 * `review` — the type needs a side the name does not give (reason `markup`).
 */
export type TypeFallback = (
  ex: ExportRow,
) => { type: string; position: Position | null; review: boolean } | null

/** Export rows (header first) keyed by promId. */
export function exportRowsById(rows: string[][]): Map<string, ExportRow> {
  const out = new Map<string, ExportRow>()
  for (const r of rows.slice(1)) {
    const row = parseExportRow(r)
    if (row.promId) out.set(row.promId, row)
  }
  return out
}

/** Build import records from the export + markup, plus skipped rows. */
export function buildRecords(
  exportRows: string[][],
  markupRows: string[][],
  models: ModelLite[],
  typeFallback?: TypeFallback,
) {
  const exports = exportRowsById(exportRows)
  const markup = new Map<string, MarkupRow>()
  for (const r of markupRows.slice(1)) {
    const row = parseMarkupRow(r)
    if (row.promId) markup.set(row.promId, row)
  }

  // Type / position / markup-review per row: the markup first, then the fallback.
  const typed = new Map<string, { type: string; position: string | null; review: boolean }>()
  for (const [promId, ex] of exports) {
    const mk = markup.get(promId)
    if (mk?.type) {
      typed.set(promId, {
        type: mk.type,
        position: positionFromLabel(mk.position ?? ''),
        review: mk.status === 'Перевірити',
      })
    } else if (!mk && typeFallback) {
      const t = typeFallback(ex)
      if (t) typed.set(promId, { type: t.type, position: t.position, review: t.review })
    }
  }

  // Shared-OEM index (Р47): a normalized code on ≥ 2 distinct part types.
  const kodCounts = countCodes([...exports.values()].map((e) => e.kod))
  const codeIndex = buildCodeTypeIndex(
    [...exports.values()].map((e) => ({
      oem: oemCandidates(e),
      type: typed.get(e.promId)?.type ?? '',
    })),
  )

  const records: ImportRecord[] = []
  const skipped: SkippedRow[] = []

  for (const [promId, ex] of exports) {
    const t = typed.get(promId)
    const partTypeName = t?.type ?? ''
    if (!partTypeName) {
      skipped.push({ promId, name: ex.nameUk, reason: 'тип не розпізнано (markup)' })
      continue
    }

    const reasons = new Set<string>()
    if (t?.review) reasons.add('markup')
    if (ex.images.length === 0) reasons.add('no_photo')
    if (ex.priceFrom) reasons.add('price_from')
    if (ex.currency && ex.currency !== 'UAH') reasons.add('currency')

    const avail = resolveAvailability(ex.avail, ex.qty)
    avail.reasons.forEach((r) => reasons.add(r))

    const model = resolveModel(
      ex.group,
      ex.nameUk,
      charValue(ex, 'Сумісність з моделлю'),
      models,
      partTypeName,
      ex.nameRu,
    )
    model.reasons.forEach((r) => reasons.add(r))

    // OEM: drop codes shared across ≥ 2 types so they never pull a wrong-type
    // alternative (Р47). The product itself is NOT hidden for this (owner 30.11,
    // Р47 clarification) — the dropped code stays in searchKeywords (old code).
    const oemOut: string[] = []
    for (const cand of oemCandidates(ex)) {
      const n = normalizeOem(cand)
      if (!n) continue
      if ((codeIndex.get(n)?.size ?? 0) < 2) oemOut.push(cand)
    }

    const { sku, reason: skuReason } = resolveSku(ex.kod, promId, kodCounts)

    // Old Prom code kept for search (Р59): appended to searchKeywords.
    const searchUk = [ex.searchUk, ex.kod].filter(Boolean).join(' ')
    const searchRu = [ex.searchRu, ex.kod].filter(Boolean).join(' ')

    const isOriginalRaw = charValue(ex, 'Тип запчастини').toLowerCase()
    const isOriginal = isOriginalRaw.includes('ригінал')
      ? 'original'
      : isOriginalRaw.includes('налог')
        ? 'analog'
        : null

    const specs = ex.chars
      .filter((c) => !CHAR_SKIP.has(c.name))
      .map((c) => ({ label: c.name, value: c.value }))

    records.push({
      promId,
      sku,
      skuReason,
      oldKod: ex.kod,
      nameUk: ex.nameUk || ex.nameRu || sku,
      nameRu: ex.nameRu || ex.nameUk || sku,
      slug: productSlug(ex.nameUk || sku),
      partTypeName,
      position: t?.position ?? null,
      modelSlug: model.modelSlug,
      alsoFitsSlugs: model.alsoFitsSlugs,
      descUk: cleanDescriptionLines(ex.descUk),
      descRu: cleanDescriptionLines(ex.descRu),
      conditionText: charValue(ex, 'Стан') || 'Без зауважень',
      isOriginal,
      price: ex.price > 0 ? ex.price : 1,
      quantity: avail.quantity,
      baseStatus: avail.status === 'sold' ? 'sold' : 'in_stock',
      searchUk,
      searchRu,
      specs,
      oem: oemOut,
      images: ex.images,
      needsReview: reasons.size > 0,
      reasons: [...reasons],
      location: ex.location,
    })
  }
  return { records, skipped }
}
