/**
 * Minimal, dependency-free .xlsx reader (STAGE_IMPORT). An .xlsx is a ZIP of XML
 * parts; we read the central directory, inflate the parts we need with the
 * built-in `zlib`, and parse them with `fast-xml-parser` (already a dependency).
 * Enough for the Prom export and markup — shared strings + cell values as text.
 * No streaming, no zip64, no styles: files are < 2 MB. Adding SheetJS would be a
 * new dependency; this keeps the importer portable (no npm/native binary).
 */
import { inflateRawSync } from 'zlib'

import { XMLParser } from 'fast-xml-parser'

type ZipEntry = { name: string; method: number; offset: number; compSize: number }

/** Parse the ZIP central directory into a name → entry map. */
function readZip(buf: Buffer): Map<string, ZipEntry> {
  // Locate End Of Central Directory record (signature 0x06054b50), scanning back
  // from the end (comment is normally empty, but allow up to 64 KB).
  const maxBack = Math.min(buf.length, 0x10000 + 22)
  let eocd = -1
  for (let i = buf.length - 22; i >= buf.length - maxBack && i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('xlsx: EOCD not found (not a zip?)')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16) // central directory offset
  const entries = new Map<string, ZipEntry>()
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('xlsx: bad central header')
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    entries.set(name, { name, method, offset: localOffset, compSize })
    p += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

/** Inflate (or copy) a single entry's bytes to a UTF-8 string. */
function readEntry(buf: Buffer, entry: ZipEntry): string {
  // Local file header: data starts after the (possibly different) local name +
  // extra fields, so re-read their lengths from the local header.
  const lh = entry.offset
  if (buf.readUInt32LE(lh) !== 0x04034b50) throw new Error('xlsx: bad local header')
  const nameLen = buf.readUInt16LE(lh + 26)
  const extraLen = buf.readUInt16LE(lh + 28)
  const start = lh + 30 + nameLen + extraLen
  const raw = buf.subarray(start, start + entry.compSize)
  if (entry.method === 0) return raw.toString('utf8')
  if (entry.method === 8) return inflateRawSync(raw).toString('utf8')
  throw new Error(`xlsx: unsupported compression ${entry.method} for ${entry.name}`)
}

const COL_RE = /^([A-Z]+)/
/** Column letters (A, B, …, AA) → zero-based index. */
function colIndex(ref: string): number {
  const m = COL_RE.exec(ref)
  if (!m) return 0
  let n = 0
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  // HTML punctuation seen in Prom descriptions/names (ndash/mdash/bull/rsquo/
  // times are present in the current export; the rest are common and cheap to
  // keep). fast-xml-parser decodes only the XML set + numeric refs; HTML names
  // reach us literal, so they must be mapped here or they show up on the page.
  ndash: '–',
  mdash: '—',
  bull: '•',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  times: '×',
  middot: '·',
  deg: '°',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  minus: '−',
  nbsp: ' ',
}
/**
 * Decode HTML entities left in cell text. Some Prom tooling double-encodes
 * cells (XML holds `&amp;#1050;`), so after the XML pass a literal `&#1050;`
 * remains — decode numeric (`&#dd;`, `&#xHH;`) and a few named refs here.
 */
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : Number(body.slice(1))
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return NAMED[body] ?? m
  })
}

export type Sheet = { name: string; rows: string[][] }

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  // Keep arrays predictable for the structures we touch.
  isArray: (name) => ['sheet', 'row', 'c', 'si', 'r', 't'].includes(name),
})

function textOf(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  const o = node as Record<string, unknown>
  if ('#text' in o) return String(o['#text'])
  // shared-string rich text: { r: [{ t }] } or { t }
  if ('t' in o) return textOf(o.t)
  if ('r' in o) return textOf(o.r)
  return ''
}

/** Read every sheet of an .xlsx file into rows of trimmed cell strings. */
export function readWorkbook(fileBuffer: Buffer): Sheet[] {
  const zip = readZip(fileBuffer)
  const get = (name: string) => {
    const e = zip.get(name)
    return e ? readEntry(fileBuffer, e) : null
  }

  // Shared strings (cells of type "s" index into this table).
  const shared: string[] = []
  const ssXml = get('xl/sharedStrings.xml')
  if (ssXml) {
    const doc = parser.parse(ssXml) as { sst?: { si?: unknown[] } }
    for (const si of doc.sst?.si ?? []) shared.push(decodeEntities(textOf(si)))
  }

  // Workbook: sheet name → r:id, and rels: r:id → target part.
  const wbDoc = parser.parse(get('xl/workbook.xml') ?? '') as {
    workbook?: { sheets?: { sheet?: Record<string, string>[] } }
  }
  const relsDoc = parser.parse(get('xl/_rels/workbook.xml.rels') ?? '') as {
    Relationships?: { Relationship?: Record<string, string>[] }
  }
  const relTarget = new Map<string, string>()
  const relArr = relsDoc.Relationships?.Relationship
  for (const rel of Array.isArray(relArr) ? relArr : relArr ? [relArr] : []) {
    relTarget.set(rel['@_Id'], rel['@_Target'])
  }

  const sheets: Sheet[] = []
  for (const sh of wbDoc.workbook?.sheets?.sheet ?? []) {
    const name = sh['@_name']
    const rid = sh['@_r:id']
    let target = relTarget.get(rid) ?? ''
    if (target.startsWith('/')) target = target.slice(1)
    else if (!target.startsWith('xl/')) target = 'xl/' + target
    const xml = get(target)
    if (!xml) continue
    sheets.push({ name, rows: readSheet(xml, shared) })
  }
  return sheets
}

function readSheet(xml: string, shared: string[]): string[][] {
  const doc = parser.parse(xml) as {
    worksheet?: { sheetData?: { row?: Record<string, unknown>[] } }
  }
  const rows: string[][] = []
  for (const r of doc.worksheet?.sheetData?.row ?? []) {
    const cells = (r.c as Record<string, unknown>[] | undefined) ?? []
    const out: string[] = []
    for (const c of cells) {
      const ref = (c['@_r'] as string) ?? ''
      const idx = ref ? colIndex(ref) : out.length
      const type = c['@_t'] as string | undefined
      let val = ''
      if (type === 's') {
        const v = textOf(c.v)
        val = shared[Number(v)] ?? ''
      } else if (type === 'inlineStr') {
        val = decodeEntities(textOf(c.is))
      } else {
        val = decodeEntities(textOf(c.v))
      }
      while (out.length < idx) out.push('')
      out[idx] = val
    }
    rows.push(out)
  }
  return rows
}
