import { readFile } from 'node:fs/promises'

import type { Payload } from 'payload'

import { buildWorkbook, type SheetSpec } from '@/lib/xlsx/workbook'
import {
  headerColumns,
  indexToCol,
  listRows,
  mapRows,
  readSharedStrings,
  rowCells,
  setRowCell,
  sheetPartByName,
  stringCellXml,
} from '@/lib/xlsx/sheet'
import { entryContent, readZip, withContent, writeZip } from '@/lib/xlsx/zip'

import { escapeCellText, isResultColumn, RESULT_HEADER } from './columns'
import { uploadPath } from './dir'
import type { Msg } from './parse'
import { ImportError, pool } from './service'
import { readImportTable } from './table'

/**
 * Files of a batch (batch 26, session 26.2b, ARCH §4.3, §9):
 * - the result table — the client's own file with point edits only: «Артикул»
 *   of every created product, and a «Результат імпорту» column; the client's
 *   formatting stays. Uploaded again, rows with an article are updates — no
 *   duplicates; the result column is never read as data.
 * - the error file — only the rows with errors, the client's columns plus the
 *   reason, to fix and upload again.
 * Cells are inline strings (Excel never runs them as formulas); our texts
 * starting with `= + - @` are escaped with an apostrophe.
 */

export type ResultRow = {
  sheet: string
  row_number: string
  raw: Record<string, string>
  kind: 'new' | 'update' | 'skip' | null
  errors: Msg[] | null
  outcome: string | null
  outcome_text: string | null
  sku: string | null
  part_type: string | null
  similar: boolean
  photo_errors: string[] | null
}

async function batchFiles(payload: Payload, batchId: number) {
  const db = pool(payload)
  const up = await db.query<{ id: number; file_name: string; file_removed: boolean }>(
    `SELECT id, file_name, file_removed FROM import_uploads
     WHERE batch_id = $1 AND kind = 'table' AND state = 'complete' ORDER BY id DESC LIMIT 1`,
    [batchId],
  )
  const table = up.rows[0]
  if (!table) throw new ImportError('У партії немає таблиці.', 404)
  const rows = await db.query<ResultRow>(
    `SELECT r.sheet, r.row_number, r.raw, r.kind, r.errors, r.outcome, r.outcome_text,
            p.sku, r.data->>'partTypeId' AS part_type,
            coalesce(jsonb_array_length(r.similar_to), 0) > 0 AS similar,
            (SELECT array_agg(split_part(ph.entry_name, '/', -1) || ' — ' || coalesce(ph.error, 'помилка'))
               FROM import_photos ph WHERE ph.row_id = r.id AND ph.state = 'error') AS photo_errors
     FROM import_rows r LEFT JOIN products p ON p.id = r.product_id
     WHERE r.batch_id = $1 ORDER BY r.id`,
    [batchId],
  )
  return { table, rows: rows.rows }
}

const errorsText = (r: ResultRow) => (r.errors ?? []).map((e) => e.text).join(' ')

/** One line of «Результат імпорту». */
export function resultText(r: ResultRow): string {
  if (r.kind === 'skip') return 'Порожній рядок — пропущено.'
  if (r.errors?.length) return `Помилка: ${errorsText(r)}`
  switch (r.outcome) {
    case 'created':
      if (r.outcome_text === 'Чернетку видалено.') return 'Чернетку видалено.'
      return [
        `Створено чернетку ${r.sku ?? ''}.`,
        r.outcome_text,
        r.photo_errors?.length ? `Фото з помилкою: ${r.photo_errors.join('; ')}.` : null,
      ]
        .filter(Boolean)
        .join(' ')
    case 'updated':
      return ['Оновлено.', r.outcome_text].filter(Boolean).join(' ')
    case 'unchanged':
      return ['Без змін.', r.outcome_text].filter(Boolean).join(' ')
    case 'changed':
      return 'Картку змінено між переглядом і підтвердженням — перевірте ще раз.'
    case 'error':
      return r.outcome_text ?? 'Помилка.'
  }
  if (r.kind === 'new' && r.part_type == null) return 'Не створено: не вибрано тип деталі.'
  if (r.kind === 'new' && r.similar)
    return 'Не створено: можливо, вже імпортовано — створення не підтверджено.'
  return 'Не виконано: не підтверджено.'
}

const fileStem = (name: string) => name.replace(/\.xlsx$/i, '')

/** A row of the result table: where it is in the client's file and what to write. */
export type ResultCell = { sheet: string; rowNumber: number; sku: string | null; text: string }

/**
 * The client's file with point edits (pure): «Артикул» of created rows (`sku`)
 * and «Результат імпорту» (an existing result column is reused, so a result
 * uploaded again and downloaded again does not grow a second one).
 */
export function fillResultTable(buf: Buffer, cells: ResultCell[]): Buffer {
  const read = readImportTable(buf)
  if (!read.ok) throw new ImportError(read.reason, 422)
  const entries = readZip(buf)
  const shared = readSharedStrings(entries)
  const replaced = new Map<string, Buffer>()

  for (const sheet of read.sheets) {
    const part = sheetPartByName(entries, sheet.name)
    const entry = part ? entries.find((e) => e.name === part) : undefined
    if (!entry) continue
    const mine = new Map(cells.filter((r) => r.sheet === sheet.name).map((r) => [r.rowNumber, r]))
    if (!mine.size) continue
    const xml = entryContent(entry).toString('utf8')
    const header = listRows(xml).find((r) => r.r === sheet.headerRow)
    if (!header) continue
    const cols = headerColumns(header.xml, shared)
    let last = Math.max(0, ...rowCells(header.xml).map((c) => c.colIndex))
    const skuHeader = sheet.columns.sku
    let skuCol = skuHeader ? cols.get(skuHeader) : undefined
    const addSku = !skuCol
    if (!skuCol) skuCol = indexToCol(++last)
    let resultCol = [...cols.entries()].find(([h]) => isResultColumn(h))?.[1]
    if (!resultCol) resultCol = indexToCol(++last)
    const sCol = skuCol
    const rCol = resultCol
    const put = (rowXml: string, col: string, r: number, value: string) =>
      setRowCell(rowXml, col, (attrs) => stringCellXml(`${col}${r}`, escapeCellText(value), attrs))
    const out = mapRows(xml, (row) => {
      if (row.r === sheet.headerRow) {
        let x = put(row.xml, rCol, row.r, RESULT_HEADER)
        if (addSku) x = put(x, sCol, row.r, 'Артикул')
        return x
      }
      const r = mine.get(row.r)
      if (!r) return row.xml
      let x = put(row.xml, rCol, row.r, r.text)
      if (r.sku) x = put(x, sCol, row.r, r.sku)
      return x
    })
    replaced.set(entry.name, Buffer.from(out, 'utf8'))
  }
  return writeZip(
    entries.map((e) => {
      const content = replaced.get(e.name)
      return content ? withContent(e, content) : e
    }),
  )
}

/** The client's table with the articles of created products and the result column. */
export async function buildResultTable(
  payload: Payload,
  batchId: number,
): Promise<{ file: Buffer; name: string }> {
  const { table, rows } = await batchFiles(payload, batchId)
  if (table.file_removed) throw new ImportError('Файл таблиці вже видалено з сервера.', 410)
  let buf: Buffer
  try {
    buf = await readFile(uploadPath(batchId, table.id))
  } catch {
    throw new ImportError('Файл таблиці вже видалено з сервера.', 410)
  }
  const file = fillResultTable(
    buf,
    rows.map((r) => ({
      sheet: r.sheet,
      rowNumber: Number(r.row_number),
      sku: r.outcome === 'created' && r.sku ? r.sku : null,
      text: resultText(r),
    })),
  )
  return { file, name: `${fileStem(table.file_name)} — результат імпорту ${batchId}.xlsx` }
}

/** Only the rows with errors: the client's columns as read, plus the reason. */
export async function buildErrorTable(
  payload: Payload,
  batchId: number,
): Promise<{ file: Buffer; name: string; rows: number }> {
  const { table, rows } = await batchFiles(payload, batchId)
  const bad = rows.filter((r) => r.errors?.length || r.outcome === 'error')
  const cat = await pool(payload).query<{
    catalog: { sheets?: { name: string; headers?: string[] }[] }
  }>('SELECT catalog FROM import_uploads WHERE id = $1', [table.id])
  const sheets: SheetSpec[] = []
  for (const s of cat.rows[0]?.catalog?.sheets ?? []) {
    const mine = bad.filter((r) => r.sheet === s.name)
    if (!mine.length) continue
    const headers = (s.headers ?? []).filter((h) => !isResultColumn(h))
    sheets.push({
      name: s.name.slice(0, 31),
      header: true,
      cols: [...headers.map(() => ({ width: 18, text: true })), { width: 60, wrap: true }],
      rows: [
        [...headers, RESULT_HEADER],
        ...mine.map((r) => [
          ...headers.map((h) => escapeCellText(r.raw[h] ?? '')),
          escapeCellText(resultText(r)),
        ]),
      ],
    })
  }
  if (!sheets.length)
    sheets.push({ name: 'Помилки', rows: [['Рядків з помилками немає.']], cols: [{ width: 40 }] })
  return {
    file: buildWorkbook(sheets),
    name: `${fileStem(table.file_name)} — помилки імпорту ${batchId}.xlsx`,
    rows: bad.length,
  }
}

/** Header value for a download with a Ukrainian file name. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}
