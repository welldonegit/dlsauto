import {
  COL_AVAILABILITY,
  COL_PROM_ID,
  COL_QUANTITY,
  matchSummary,
  normalizePromId,
  promIdToSku,
  PromExportError,
  requireColumn,
  type MatchSummary,
  type SiteProductRef,
} from '@/integrations/prom/export-match'
import type { XlsxValue } from '@/lib/xlsx/write'

/**
 * Initial KeyCRM stock from a FRESH Prom export (owner 03.12, refines Р27: the
 * KeyCRM warehouse is empty, so the starting stock comes from Prom at the moment
 * of loading; the client reconciles afterwards). Our own `quantity` is NOT used —
 * import set sold parts to 1 (Р57) and local reserves already reduced it.
 *
 * Rule per «Наявність»:
 *   «+» or «!» → «Кількість» (empty or 0 → 1)
 *   «-»        → 0
 *   a number (під замовлення N днів) → 0
 *   anything else (empty, «&» очікується, «@» послуга) → 0 — Prom itself treats
 *   these as «Немає в наявності».
 */
export function promStockQuantity(availability: string, quantity: string): number {
  const a = (availability ?? '').trim()
  if (a !== '+' && a !== '!') return 0
  const n = Number(
    String(quantity ?? '')
      .trim()
      .replace(',', '.'),
  )
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

export const KEYCRM_STOCK_HEADERS = ['Артикул', 'Кількість'] as const

export type StockLine = { sku: string; quantity: number }

export type StockResult = {
  lines: StockLine[]
  summary: MatchSummary & { quantitySum: number; zeros: number }
}

/**
 * Stock lines from the products sheet of a Prom export (`rows[0]` = header),
 * matched by «Унікальний_ідентифікатор» → promId → sku. Unmatched rows are left
 * out (listed in the summary).
 */
export function buildStockLines(rows: string[][], products: SiteProductRef[]): StockResult {
  if (rows.length === 0) throw new PromExportError('Файл порожній.')
  const header = rows[0]
  const iId = requireColumn(header, COL_PROM_ID)
  const iAvail = requireColumn(header, COL_AVAILABILITY)
  const iQty = requireColumn(header, COL_QUANTITY)
  const map = promIdToSku(products)
  const data = rows.slice(1).filter((r) => r.some((c) => (c ?? '').trim() !== ''))
  const lines: StockLine[] = []
  for (const r of data) {
    const sku = map.get(normalizePromId(r[iId]))
    if (!sku) continue
    lines.push({ sku, quantity: promStockQuantity(r[iAvail] ?? '', r[iQty] ?? '') })
  }
  const summary = matchSummary(
    data.map((r) => r[iId] ?? ''),
    products,
  )
  return {
    lines,
    summary: {
      ...summary,
      quantitySum: lines.reduce((n, l) => n + l.quantity, 0),
      zeros: lines.filter((l) => l.quantity === 0).length,
    },
  }
}

/** Header + lines for the .xlsx («Артикул», «Кількість»). */
export function stockRows(lines: StockLine[]): XlsxValue[][] {
  return [[...KEYCRM_STOCK_HEADERS], ...lines.map((l) => [l.sku, l.quantity])]
}
