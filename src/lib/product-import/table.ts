import {
  cellValue,
  listRows,
  readSharedStrings,
  rowCells,
  sheetPartByName,
  xmlUnescape,
} from '@/lib/xlsx/sheet'
import { entryContent, readZip, type ZipEntry } from '@/lib/xlsx/zip'

import {
  commonColumn,
  isResultColumn,
  unescapeCellText,
  NON_DATA_SHEETS,
  TEMPLATE_MARKER,
  TEMPLATE_META_SHEET,
  type CommonColumn,
} from './columns'
import { IMPORT_LIMITS } from './limits'
import { nameKey } from './names'
import { isOle2, isZipStart } from './sniff'

/**
 * Read a client import table (batch 26, ARCH §9, §10): .xlsx only; columns by
 * header; formulas are never computed (the saved value is read) and external
 * links are not followed. A data sheet is any sheet (except the instruction,
 * model list, example and service sheets) whose header row has «Назва» and
 * «Авто». A data row is a row with any value besides «Артикул» — v4 / v5 ship
 * 1000 rows per sheet with only the article code filled in.
 */

export type TableTemplate = 'v4' | 'v5' | 'site'

export type TableRow = {
  sheet: string
  /** Row number as Excel shows it. */
  rowNumber: number
  /** Header text → cell text (trimmed). Empty cells are left out. */
  raw: Record<string, string>
}

export type TableSheet = {
  name: string
  /** Row number of the header row (Excel's). */
  headerRow: number
  headers: string[]
  /** Header → common column (category columns are not listed). */
  columns: Partial<Record<CommonColumn, string>>
  rows: number
}

export type TableRead =
  | { ok: true; template: TableTemplate; sheets: TableSheet[]; rows: TableRow[] }
  | { ok: false; reason: string }

type SheetRef = { name: string; hidden: boolean }

function sheetList(entries: ZipEntry[]): SheetRef[] {
  const wb = entries.find((e) => e.name === 'xl/workbook.xml')
  if (!wb) return []
  const xml = entryContent(wb).toString('utf8')
  return [...xml.matchAll(/<sheet\b([^>]*?)\/?>/g)].map((m) => ({
    name: xmlUnescape(/\bname="([^"]*)"/.exec(m[1])?.[1] ?? ''),
    hidden: /\bstate="(hidden|veryHidden)"/.test(m[1]),
  }))
}

function sheetRows(entries: ZipEntry[], sheet: string, shared: string[]) {
  const part = sheetPartByName(entries, sheet)
  const entry = part ? entries.find((e) => e.name === part) : undefined
  if (!entry) return []
  return listRows(entryContent(entry).toString('utf8')).map((row) => ({
    r: row.r,
    cells: rowCells(row.xml).map((c) => ({ col: c.colIndex, value: cellValue(c, shared).trim() })),
  }))
}

const HEADER_SCAN_ROWS = 5

export function readImportTable(file: Buffer): TableRead {
  if (isOle2(file))
    return { ok: false, reason: 'Формат .xls не підтримується. Збережіть таблицю як .xlsx.' }
  if (!isZipStart(file)) return { ok: false, reason: 'Це не таблиця .xlsx.' }
  let entries: ZipEntry[]
  try {
    entries = readZip(file)
  } catch {
    return { ok: false, reason: 'Файл таблиці пошкоджений.' }
  }
  const names = new Set(entries.map((e) => e.name))
  if (names.has('mimetype') || !names.has('xl/workbook.xml'))
    return { ok: false, reason: 'Це не таблиця Excel (.xlsx). Збережіть таблицю як .xlsx.' }
  if (names.has('xl/vbaProject.bin'))
    return {
      ok: false,
      reason: 'Таблиця з макросами (.xlsm) не приймається. Збережіть як звичайну .xlsx.',
    }

  let shared: string[]
  try {
    shared = readSharedStrings(entries)
  } catch {
    return { ok: false, reason: 'Файл таблиці пошкоджений.' }
  }
  const sheets = sheetList(entries)
  const isSite = sheets.some(
    (s) =>
      s.name === TEMPLATE_META_SHEET &&
      sheetRows(entries, s.name, shared)[0]?.cells[0]?.value === TEMPLATE_MARKER,
  )

  const outSheets: TableSheet[] = []
  const rows: TableRow[] = []
  let hasCross = false
  for (const s of sheets) {
    if (s.hidden || NON_DATA_SHEETS.has(nameKey(s.name))) continue
    const all = sheetRows(entries, s.name, shared)
    const headerIdx = all.slice(0, HEADER_SCAN_ROWS).findIndex((r) => {
      const cols = new Set(r.cells.map((c) => commonColumn(c.value)))
      return cols.has('name') && cols.has('model')
    })
    if (headerIdx < 0) continue
    const headerRow = all[headerIdx]
    const headerAt = new Map<number, string>()
    const columns: Partial<Record<CommonColumn, string>> = {}
    for (const c of headerRow.cells) {
      if (!c.value || [...headerAt.values()].includes(c.value) || isResultColumn(c.value)) continue
      headerAt.set(c.col, c.value)
      const common = commonColumn(c.value)
      if (common && !columns[common]) columns[common] = c.value
    }
    if (columns.cross) hasCross = true
    let count = 0
    for (const r of all.slice(headerIdx + 1)) {
      const raw: Record<string, string> = {}
      let data = false
      for (const c of r.cells) {
        const h = headerAt.get(c.col)
        if (!h || !c.value) continue
        const value = unescapeCellText(c.value)
        if (!value) continue
        raw[h] = value
        if (h !== columns.sku) data = true
      }
      if (!data) continue
      rows.push({ sheet: s.name, rowNumber: r.r, raw })
      count++
      if (rows.length > IMPORT_LIMITS.tableRows)
        return {
          ok: false,
          reason: `Забагато рядків: понад ${IMPORT_LIMITS.tableRows}. Розділіть таблицю на кілька.`,
        }
    }
    outSheets.push({
      name: s.name,
      headerRow: headerRow.r,
      headers: [...headerAt.values()],
      columns,
      rows: count,
    })
  }
  if (outSheets.length === 0)
    return {
      ok: false,
      reason: 'Не знайдено аркуша з колонками «Назва» і «Авто». Використайте шаблон.',
    }
  const template: TableTemplate = isSite ? 'site' : hasCross ? 'v5' : 'v4'
  return { ok: true, template, sheets: outSheets, rows }
}
