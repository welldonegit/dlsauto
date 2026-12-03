import { entryContent, type ZipEntry } from './zip'

/**
 * Surgical worksheet-XML helpers (STAGE_FEEDS_1). A cell is changed by replacing
 * its `<c>` element as text, so everything else in the part — other cells,
 * styles, row attributes, whitespace — stays byte for byte. Values are read
 * from inline strings, shared strings and plain `<v>` cells.
 */

/** «A» → 0, «Z» → 25, «AA» → 26. */
export function colToIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** 0 → «A», 25 → «Z», 26 → «AA». */
export function indexToCol(index: number): string {
  let n = index + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const XML_NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Decode the XML escapes of a text node (only XML's own set + numeric refs). */
export function xmlUnescape(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (m, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1))
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return XML_NAMED[body] ?? m
  })
}

// XML 1.0 forbids most C0 control characters even escaped.
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g

/** Escape text for an XML text node / attribute. */
export function xmlEscape(s: string): string {
  return s
    .replace(XML_INVALID, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const T_RE = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g

/** Text of all `<t>` nodes (inline string or shared-string item, rich text too). */
function textNodes(xml: string): string {
  let out = ''
  for (const m of xml.matchAll(T_RE)) out += m[1] ?? ''
  return xmlUnescape(out)
}

/** Shared strings table of a workbook (empty when there is none). */
export function readSharedStrings(entries: ZipEntry[]): string[] {
  const e = entries.find((x) => x.name === 'xl/sharedStrings.xml')
  if (!e) return []
  const xml = entryContent(e).toString('utf8')
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) =>
    textNodes(m[1] ?? ''),
  )
}

/** Zip part name of a worksheet by its tab name (via workbook.xml + its rels). */
export function sheetPartByName(entries: ZipEntry[], sheetName: string): string | null {
  const get = (n: string) => {
    const e = entries.find((x) => x.name === n)
    return e ? entryContent(e).toString('utf8') : ''
  }
  const wb = get('xl/workbook.xml')
  const rels = get('xl/_rels/workbook.xml.rels')
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const attrs = m[1]
    const name = /\bname="([^"]*)"/.exec(attrs)?.[1]
    const rid = /\br:id="([^"]*)"/.exec(attrs)?.[1]
    if (!name || !rid || xmlUnescape(name) !== sheetName) continue
    for (const r of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
      if (/\bId="([^"]*)"/.exec(r[1])?.[1] !== rid) continue
      let target = /\bTarget="([^"]*)"/.exec(r[1])?.[1] ?? ''
      if (target.startsWith('/')) target = target.slice(1)
      else if (!target.startsWith('xl/')) target = 'xl/' + target
      return target
    }
  }
  return null
}

export type Cell = {
  /** Column letters, e.g. «Z». */
  col: string
  colIndex: number
  /** The `<c …>` attribute string (without the tag name). */
  attrs: string
  /** The full `<c>…</c>` (or `<c …/>`) text. */
  xml: string
}

const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g

/** Cells of one `<row>` element, in document order. */
export function rowCells(rowXml: string): Cell[] {
  const cells: Cell[] = []
  for (const m of rowXml.matchAll(CELL_RE)) {
    const ref = /\br="([A-Z]+)\d+"/.exec(m[1])?.[1]
    if (!ref) continue
    cells.push({ col: ref, colIndex: colToIndex(ref), attrs: m[1], xml: m[0] })
  }
  return cells
}

/** Value of a cell as text (shared / inline strings decoded; numbers as written). */
export function cellValue(cell: Cell, shared: string[]): string {
  const type = /\bt="([^"]*)"/.exec(cell.attrs)?.[1]
  const inner = /^<c\b[^>]*>([\s\S]*)<\/c>$/.exec(cell.xml)?.[1] ?? ''
  if (type === 'inlineStr') return textNodes(inner)
  const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1]
  if (v == null) return ''
  if (type === 's') return shared[Number(v)] ?? ''
  return xmlUnescape(v)
}

/** Style attribute of a cell (`s="3"`), to keep formatting when replacing it. */
function styleAttr(attrs: string | undefined): string {
  const s = attrs ? /\bs="([^"]*)"/.exec(attrs)?.[1] : undefined
  return s != null ? ` s="${s}"` : ''
}

/** An inline-string cell. */
export function stringCellXml(ref: string, value: string, likeAttrs?: string): string {
  const v = xmlEscape(value)
  const space = /^\s|\s$/.test(value) ? ' xml:space="preserve"' : ''
  return `<c r="${ref}"${styleAttr(likeAttrs)} t="inlineStr"><is><t${space}>${v}</t></is></c>`
}

/** A numeric cell. */
export function numberCellXml(ref: string, value: string, likeAttrs?: string): string {
  return `<c r="${ref}"${styleAttr(likeAttrs)} t="n"><v>${xmlEscape(value)}</v></c>`
}

/**
 * Put `cellXml` into column `col` of a row: replaces the existing cell, or
 * inserts it in column order. `make` gets the existing cell's attributes (to
 * keep its style) and returns the new cell text.
 */
export function setRowCell(
  rowXml: string,
  col: string,
  make: (existingAttrs: string | undefined) => string,
): string {
  const target = colToIndex(col)
  const cells = rowCells(rowXml)
  const existing = cells.find((c) => c.colIndex === target)
  if (existing) return rowXml.replace(existing.xml, () => make(existing.attrs))
  const cellXml = make(undefined)
  const after = cells.find((c) => c.colIndex > target)
  if (after) return rowXml.replace(after.xml, () => cellXml + after.xml)
  if (/\/>\s*$/.test(rowXml) && !rowXml.includes('</row>')) {
    return rowXml.replace(/\s*\/>\s*$/, () => `>${cellXml}</row>`)
  }
  return rowXml.replace(/<\/row>\s*$/, () => `${cellXml}</row>`)
}

export type SheetRow = { r: number; xml: string }

const ROW_RE = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g

/** Row number of a `<row>` element. */
export function rowNumber(rowXml: string): number {
  return Number(/^<row\b[^>]*?\br="(\d+)"/.exec(rowXml)?.[1] ?? NaN)
}

/**
 * Rewrite the rows of a worksheet: `fn` gets each row and returns its new text
 * (`''` drops the row). Everything outside `<sheetData>` is untouched.
 */
export function mapRows(sheetXml: string, fn: (row: SheetRow) => string): string {
  const open = sheetXml.search(/<sheetData\b/)
  if (open < 0) throw new Error('xlsx: worksheet without sheetData')
  const close = sheetXml.indexOf('</sheetData>', open)
  if (close < 0) return sheetXml // <sheetData/> — no rows
  const head = sheetXml.slice(0, open)
  const body = sheetXml.slice(open, close)
  const tail = sheetXml.slice(close)
  return head + body.replace(ROW_RE, (xml) => fn({ r: rowNumber(xml), xml })) + tail
}

/** Rows of a worksheet as `{ r, xml }`. */
export function listRows(sheetXml: string): SheetRow[] {
  const out: SheetRow[] = []
  mapRows(sheetXml, (row) => {
    out.push(row)
    return row.xml
  })
  return out
}

/** Map header names → column letters, from the row's cell values (first wins). */
export function headerColumns(rowXml: string, shared: string[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const c of rowCells(rowXml)) {
    const name = cellValue(c, shared).trim()
    if (name && !map.has(name)) map.set(name, c.col)
  }
  return map
}

/** Value of column `col` in a row ('' when the cell is absent). */
export function rowValue(rowXml: string, col: string, shared: string[]): string {
  const idx = colToIndex(col)
  const cell = rowCells(rowXml).find((c) => c.colIndex === idx)
  return cell ? cellValue(cell, shared) : ''
}
