import {
  headerColumns,
  listRows,
  mapRows,
  readSharedStrings,
  rowValue,
  setRowCell,
  sheetPartByName,
  stringCellXml,
} from '@/lib/xlsx/sheet'
import { entryContent, readZip, withContent, writeZip, type ZipEntry } from '@/lib/xlsx/zip'

import {
  COL_CODE,
  COL_EXTERNAL_ID,
  COL_PROM_ID,
  matchSummary,
  normalizePromId,
  promIdToSku,
  PROM_PRODUCTS_SHEET,
  PromExportError,
  type MatchSummary,
  type SiteProductRef,
} from './export-match'
import { fillGroupsTab } from './group-ids'

/**
 * Prom code replacement (STAGE_FEEDS_1 §4, Р70, FEEDS_MAPPING §1.2). Takes a
 * FRESH cabinet export and returns the same file in which only «Код_товару» and
 * «Ідентифікатор_товару» of matched rows become the sku (match: «Унікальний_
 * ідентифікатор» → promId → sku). Every other cell, column, row, the groups tab
 * and every other part of the archive stay exactly as they were: cells are
 * replaced as XML text, untouched zip parts are copied with their original
 * compressed bytes. Rows without a site product are left as they are.
 *
 * Trial mode keeps only the chosen rows (by promId list, or the first N matched)
 * — Prom recommends 5–10 first. Optionally fills «Ідентифікатор_групи» =
 * «Номер_групи» on the groups tab (only where it is empty, `fillGroupsTab`).
 */

export type CodeReplaceOptions = {
  trial?: { promIds?: string[]; first?: number }
  fillGroupIds?: boolean
}

export type CodeReplaceSummary = MatchSummary & {
  /** Cells whose value actually changed (both columns). */
  changedCells: number
  /** Rows that got the sku. */
  rowsChanged: number
  /** Data rows left in the produced file. */
  rowsInFile: number
  /** Trial promIds not found in the file. */
  trialNotFound: string[]
  /** Groups whose «Ідентифікатор_групи» was filled. */
  groupsFilled: number
}

function partEntry(entries: ZipEntry[], sheet: string): ZipEntry {
  const part = sheetPartByName(entries, sheet)
  const entry = part ? entries.find((e) => e.name === part) : undefined
  if (!entry) throw new PromExportError(`У файлі немає аркуша «${sheet}». Це вивантаження Prom?`)
  return entry
}

function requireCol(cols: Map<string, string>, name: string): string {
  const col = cols.get(name)
  if (!col) throw new PromExportError(`У файлі немає колонки «${name}». Це вивантаження Prom?`)
  return col
}

export function replacePromCodes(
  upload: Buffer,
  products: SiteProductRef[],
  opts: CodeReplaceOptions = {},
): { file: Buffer; summary: CodeReplaceSummary } {
  let entries: ZipEntry[]
  try {
    entries = readZip(upload)
  } catch {
    throw new PromExportError(
      'Не вдалося прочитати файл. Потрібне вивантаження Prom у форматі .xlsx.',
    )
  }
  const shared = readSharedStrings(entries)
  const productsEntry = partEntry(entries, PROM_PRODUCTS_SHEET)
  const xml = entryContent(productsEntry).toString('utf8')
  const rows = listRows(xml)
  if (rows.length === 0) throw new PromExportError('Аркуш товарів порожній.')

  const headerR = rows[0].r
  const cols = headerColumns(rows[0].xml, shared)
  const colId = requireCol(cols, COL_PROM_ID)
  const colCode = requireCol(cols, COL_CODE)
  const colExt = requireCol(cols, COL_EXTERNAL_ID)

  const map = promIdToSku(products)
  const data = rows.slice(1)
  const promIdOf = new Map<number, string>(
    data.map((row) => [row.r, normalizePromId(rowValue(row.xml, colId, shared))]),
  )

  // Trial selection (row numbers to keep), or null = keep every row.
  let keep: Set<number> | null = null
  let trialNotFound: string[] = []
  if (opts.trial?.promIds && opts.trial.promIds.length > 0) {
    const wanted = new Set(opts.trial.promIds.map(normalizePromId).filter(Boolean))
    keep = new Set(data.filter((row) => wanted.has(promIdOf.get(row.r) ?? '')).map((row) => row.r))
    const present = new Set([...keep].map((r) => promIdOf.get(r)))
    trialNotFound = [...wanted].filter((id) => !present.has(id))
  } else if (opts.trial?.first && opts.trial.first > 0) {
    keep = new Set(
      data
        .filter((row) => map.has(promIdOf.get(row.r) ?? ''))
        .slice(0, opts.trial.first)
        .map((row) => row.r),
    )
  }

  let changedCells = 0
  let rowsChanged = 0
  let rowsInFile = 0
  const setString = (rowXml: string, col: string, r: number, value: string) =>
    setRowCell(rowXml, col, (attrs) => stringCellXml(`${col}${r}`, value, attrs))

  const outXml = mapRows(xml, (row) => {
    if (row.r === headerR) return row.xml
    if (keep && !keep.has(row.r)) return ''
    rowsInFile++
    const sku = map.get(promIdOf.get(row.r) ?? '')
    if (!sku) return row.xml
    let next = row.xml
    for (const col of [colCode, colExt]) {
      if (rowValue(next, col, shared) !== sku) changedCells++
      next = setString(next, col, row.r, sku)
    }
    rowsChanged++
    return next
  })

  const replaced = new Map<string, Buffer>([[productsEntry.name, Buffer.from(outXml, 'utf8')]])

  let groupsFilled = 0
  if (opts.fillGroupIds) {
    const groups = fillGroupsTab(entries, shared)
    groupsFilled = groups.filled
    replaced.set(groups.entry.name, groups.content)
  }

  const file = writeZip(
    entries.map((e) => {
      const content = replaced.get(e.name)
      return content ? withContent(e, content) : e
    }),
  )

  const summary = matchSummary(
    data.map((row) => promIdOf.get(row.r) ?? ''),
    products,
  )
  return {
    file,
    summary: { ...summary, changedCells, rowsChanged, rowsInFile, trialNotFound, groupsFilled },
  }
}
