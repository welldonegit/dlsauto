import {
  cellValue,
  colToIndex,
  headerColumns,
  listRows,
  mapRows,
  numberCellXml,
  readSharedStrings,
  rowCells,
  rowValue,
  setRowCell,
  sheetPartByName,
  stringCellXml,
} from '@/lib/xlsx/sheet'
import { entryContent, readZip, withContent, writeZip, type ZipEntry } from '@/lib/xlsx/zip'

import {
  COL_GROUP_ID,
  COL_GROUP_NUMBER,
  PROM_GROUPS_SHEET,
  PROM_PRODUCTS_SHEET,
  PromExportError,
} from './export-match'

/**
 * «Ідентифікатор_групи» = «Номер_групи» for the client's groups on Prom
 * (FEEDS_MAPPING §1.4, STAGE_PROM_FEED_GROUPS). The YML feed names a group by
 * that number; Prom links a file group to an existing one by «Ідентифікатор_
 * групи», which is empty for every group in the cabinet export.
 *
 * Same way as the code replacement (`code-replace.ts`): a FRESH export in, the
 * same file out, cells replaced as XML text, untouched zip parts copied with
 * their original bytes. Only empty ids are filled; codes, product cells and
 * the products' own «Ідентифікатор_групи» column are not touched.
 */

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

/**
 * The groups tab with «Ідентифікатор_групи» = «Номер_групи» where it is empty —
 * every group, or only `only` (a «Номер_групи»). Keeps the cell type of the
 * number (numeric stays numeric).
 */
export function fillGroupsTab(
  entries: ZipEntry[],
  shared: string[],
  only?: string,
): { entry: ZipEntry; content: Buffer; filled: number; numbers: string[] } {
  const entry = partEntry(entries, PROM_GROUPS_SHEET)
  const xml = entryContent(entry).toString('utf8')
  const rows = listRows(xml)
  if (rows.length === 0) return { entry, content: Buffer.from(xml, 'utf8'), filled: 0, numbers: [] }
  const cols = headerColumns(rows[0].xml, shared)
  const colNum = requireCol(cols, COL_GROUP_NUMBER)
  const colGid = requireCol(cols, COL_GROUP_ID)
  const headerR = rows[0].r
  const numbers: string[] = []
  let filled = 0
  const out = mapRows(xml, (row) => {
    if (row.r === headerR) return row.xml
    const numCell = rowCells(row.xml).find((c) => c.colIndex === colToIndex(colNum))
    const num = numCell ? cellValue(numCell, shared).trim() : ''
    if (num) numbers.push(num)
    if (!num || (only && num !== only)) return row.xml
    if (rowValue(row.xml, colGid, shared).trim() !== '') return row.xml
    filled++
    const numeric = /\bt="n"/.test(numCell?.attrs ?? '') || !/\bt="/.test(numCell?.attrs ?? '')
    return setRowCell(row.xml, colGid, (attrs) =>
      numeric
        ? numberCellXml(`${colGid}${row.r}`, num, attrs)
        : stringCellXml(`${colGid}${row.r}`, num, attrs),
    )
  })
  return { entry, content: Buffer.from(out, 'utf8'), filled, numbers }
}

export type GroupIdsSummary = {
  /** Groups on the groups tab. */
  groupsTotal: number
  /** Groups whose id was filled. */
  groupsFilled: number
  /** Product rows left in the file. */
  rowsInFile: number
  /** Product rows in the export. */
  rowsTotal: number
}

/**
 * The file to import. Without `group` — every group filled, every product row
 * kept as is. With `group` (trial) — only that group filled, product rows of
 * that group only (unchanged), every group row kept (what Prom does with groups
 * missing from a file is not described).
 */
export function promGroupIdsFile(
  upload: Buffer,
  opts: { group?: string } = {},
): { file: Buffer; summary: GroupIdsSummary } {
  let entries: ZipEntry[]
  try {
    entries = readZip(upload)
  } catch {
    throw new PromExportError(
      'Не вдалося прочитати файл. Потрібне вивантаження Prom у форматі .xlsx.',
    )
  }
  const shared = readSharedStrings(entries)
  const group = opts.group?.trim() || undefined
  const groups = fillGroupsTab(entries, shared, group)
  if (group && !groups.numbers.includes(group)) {
    throw new PromExportError(`Групи «${group}» немає на аркуші «${PROM_GROUPS_SHEET}».`)
  }
  const replaced = new Map<string, Buffer>([[groups.entry.name, groups.content]])

  const productsEntry = partEntry(entries, PROM_PRODUCTS_SHEET)
  const xml = entryContent(productsEntry).toString('utf8')
  const rows = listRows(xml)
  const rowsTotal = Math.max(0, rows.length - 1)
  let rowsInFile = rowsTotal
  if (group && rows.length > 0) {
    const colNum = requireCol(headerColumns(rows[0].xml, shared), COL_GROUP_NUMBER)
    const headerR = rows[0].r
    rowsInFile = 0
    const out = mapRows(xml, (row) => {
      if (row.r === headerR) return row.xml
      if (rowValue(row.xml, colNum, shared).trim().replace(/\.0+$/, '') !== group) return ''
      rowsInFile++
      return row.xml
    })
    replaced.set(productsEntry.name, Buffer.from(out, 'utf8'))
  }

  const file = writeZip(
    entries.map((e) => {
      const content = replaced.get(e.name)
      return content ? withContent(e, content) : e
    }),
  )
  return {
    file,
    summary: {
      groupsTotal: groups.numbers.length,
      groupsFilled: groups.filled,
      rowsInFile,
      rowsTotal,
    },
  }
}
