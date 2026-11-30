/**
 * Column layout of the Prom export + markup, and helpers to turn raw rows into
 * typed records (STAGE_IMPORT §14). promId = «Унікальний_ідентифікатор» (col 24),
 * the key shared with the markup sheet. OEM numbers come from the «Код запчастини»
 * characteristic and «MPN» (Р47 — Код_товару is NOT treated as OEM without a check).
 */
import { normalizeOem } from '@/lib/rules'
import { POSITIONS, type Position } from '@/lib/rules/position'

// ---- export columns (Export Products Sheet) --------------------------------
export const EX = {
  kod: 0,
  nameRu: 1,
  nameUk: 2,
  searchRu: 3,
  searchUk: 4,
  descRu: 5,
  descUk: 6,
  price: 8,
  currency: 9,
  unit: 10,
  images: 14,
  avail: 15,
  qty: 16,
  group: 18,
  promId: 24,
  manufacturer: 28,
  priceFrom: 36,
  mpn: 43,
  location: 48,
  charsStart: 51, // name/unit/value triples
} as const

// ---- markup columns (Розмітка) ---------------------------------------------
export const MK = {
  promId: 0,
  kod: 1,
  name: 2,
  category: 3,
  type: 4,
  position: 5,
  avail: 6,
  status: 7,
  reason: 8,
  note: 9,
} as const

export type Characteristic = { name: string; unit: string; value: string }

export type ExportRow = {
  promId: string
  kod: string
  nameUk: string
  nameRu: string
  searchUk: string
  searchRu: string
  descUk: string
  descRu: string
  price: number
  currency: string
  unit: string
  priceFrom: boolean
  avail: string
  qty: string
  group: string
  manufacturer: string
  mpn: string
  location: string
  images: string[]
  chars: Characteristic[]
}

export type MarkupRow = {
  promId: string
  type: string
  position: string
  status: string
  reason: string
  category: string
}

const cell = (r: string[], i: number) => (i < r.length ? (r[i] ?? '').toString().trim() : '')

/** Split the repeating name/unit/value characteristic triples. */
function parseChars(r: string[]): Characteristic[] {
  const out: Characteristic[] = []
  for (let i = EX.charsStart; i + 2 < r.length + 3; i += 3) {
    const name = cell(r, i)
    const value = cell(r, i + 2)
    if (name && value) out.push({ name, unit: cell(r, i + 1), value })
  }
  return out
}

export function parseExportRow(r: string[]): ExportRow {
  return {
    promId: cell(r, EX.promId),
    kod: cell(r, EX.kod),
    nameUk: cell(r, EX.nameUk),
    nameRu: cell(r, EX.nameRu),
    searchUk: cell(r, EX.searchUk),
    searchRu: cell(r, EX.searchRu),
    descUk: cell(r, EX.descUk),
    descRu: cell(r, EX.descRu),
    price: Number((cell(r, EX.price) || '0').replace(',', '.')) || 0,
    currency: cell(r, EX.currency) || 'UAH',
    unit: cell(r, EX.unit),
    priceFrom: cell(r, EX.priceFrom) === '+',
    avail: cell(r, EX.avail),
    qty: cell(r, EX.qty),
    group: cell(r, EX.group),
    manufacturer: cell(r, EX.manufacturer),
    mpn: cell(r, EX.mpn),
    location: cell(r, EX.location),
    images: cell(r, EX.images)
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean),
    chars: parseChars(r),
  }
}

export function parseMarkupRow(r: string[]): MarkupRow {
  return {
    promId: cell(r, MK.promId),
    type: cell(r, MK.type),
    position: cell(r, MK.position),
    status: cell(r, MK.status),
    reason: cell(r, MK.reason),
    category: cell(r, MK.category),
  }
}

/** First value of a named characteristic (e.g. «Код запчастини», «Сумісність з моделлю»). */
export function charValue(row: ExportRow, name: string): string {
  return row.chars.find((c) => c.name === name)?.value ?? ''
}

/** Markup «Розташування» uk label → position value. Empty → null. */
export function positionFromLabel(label: string): Position | null {
  const l = label.trim()
  if (!l) return null
  return (POSITIONS.find((p) => p.label === l)?.value as Position) ?? null
}

/** OEM candidates for a product: «Код запчастини» + «MPN» (Р47). */
export function oemCandidates(row: ExportRow): string[] {
  const out: string[] = []
  const kz = charValue(row, 'Код запчастини')
  if (kz)
    out.push(
      ...kz
        .split(/[,;/]/)
        .map((s) => s.trim())
        .filter(Boolean),
    )
  if (row.mpn)
    out.push(
      ...row.mpn
        .split(/[,;/]/)
        .map((s) => s.trim())
        .filter(Boolean),
    )
  // Dedup preserving order.
  return [...new Set(out)]
}

/**
 * Index normalized OEM code → set of part-type names it appears on, across all
 * products. A code on ≥ 2 distinct types is "shared" and must not go into oem[]
 * (Р47) — it lands in the review queue instead.
 */
export function buildCodeTypeIndex(
  products: { oem: string[]; type: string }[],
): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>()
  for (const p of products) {
    if (!p.type) continue
    for (const raw of p.oem) {
      const n = normalizeOem(raw)
      if (!n) continue
      if (!index.has(n)) index.set(n, new Set())
      index.get(n)!.add(p.type)
    }
  }
  return index
}

/** A normalized code is shared when it sits on ≥ 2 distinct part types (Р47). */
export function isSharedCode(normalized: string, index: Map<string, Set<string>>): boolean {
  return (index.get(normalized)?.size ?? 0) >= 2
}
