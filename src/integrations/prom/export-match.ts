/**
 * Matching rows of a Prom cabinet export to site products (STAGE_FEEDS_1):
 * «Унікальний_ідентифікатор» (Prom's own id) = our `promId` → `sku`. Shared by
 * the KeyCRM stock file and the Prom code replacement.
 */

export const PROM_PRODUCTS_SHEET = 'Export Products Sheet'
export const PROM_GROUPS_SHEET = 'Export Groups Sheet'

export const COL_PROM_ID = 'Унікальний_ідентифікатор'
export const COL_CODE = 'Код_товару'
export const COL_EXTERNAL_ID = 'Ідентифікатор_товару'
export const COL_AVAILABILITY = 'Наявність'
export const COL_QUANTITY = 'Кількість'
export const COL_GROUP_NUMBER = 'Номер_групи'
export const COL_GROUP_ID = 'Ідентифікатор_групи'

/** A promId as written in a cell («2703834567», «2703834567.0») → «2703834567». */
export function normalizePromId(v: string | null | undefined): string {
  const s = (v ?? '').trim()
  const m = /^(\d+)(?:\.0+)?$/.exec(s)
  return m ? m[1] : s
}

export type SiteProductRef = { sku: string; promId?: string | null }

/** promId → sku over the site's products (products without promId are skipped). */
export function promIdToSku(products: SiteProductRef[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const p of products) {
    const id = normalizePromId(p.promId)
    if (id) map.set(id, p.sku)
  }
  return map
}

export type MatchSummary = {
  /** Data rows in the file (header excluded). */
  rowsTotal: number
  /** Rows whose promId belongs to a site product. */
  matched: number
  /** promIds of rows without a site product (row order). */
  unmatchedPromIds: string[]
  /** Site products absent from the file (by sku, sorted). */
  siteNotInFile: string[]
}

/** Summary of a file's promIds against the site's products. */
export function matchSummary(filePromIds: string[], products: SiteProductRef[]): MatchSummary {
  const map = promIdToSku(products)
  const inFile = new Set<string>()
  const unmatched: string[] = []
  let matched = 0
  for (const raw of filePromIds) {
    const id = normalizePromId(raw)
    inFile.add(id)
    if (map.has(id)) matched++
    else unmatched.push(id || '(порожньо)')
  }
  const siteNotInFile = products
    .filter((p) => !inFile.has(normalizePromId(p.promId)))
    .map((p) => p.sku)
    .sort()
  return { rowsTotal: filePromIds.length, matched, unmatchedPromIds: unmatched, siteNotInFile }
}

/** Index of a header (exact name, first occurrence) or throw a readable error. */
export function requireColumn(header: string[], name: string): number {
  const i = header.findIndex((h) => h.trim() === name)
  if (i < 0) throw new PromExportError(`У файлі немає колонки «${name}». Це вивантаження Prom?`)
  return i
}

/** A user-facing problem with the uploaded file. */
export class PromExportError extends Error {}
