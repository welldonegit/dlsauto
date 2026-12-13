/**
 * Folder and file names of import archives (batch 26, ARCH §8).
 *
 * - Compare: Unicode NFC (Mac stores «й», «ї» decomposed), outer spaces trimmed,
 *   case-insensitive (uk), apostrophe variants as one, inner spaces collapsed.
 * - Decode an entry name: flag 11 → UTF-8; Info-ZIP Unicode Path extra field
 *   (0x7075) → its UTF-8; otherwise bytes that are valid UTF-8 → UTF-8, else
 *   CP866 (Windows Explorer with Cyrillic names).
 * - Service files (macOS `__MACOSX/`, `._*`, `.DS_Store`; Windows `Thumbs.db`,
 *   `desktop.ini`) are skipped without an error.
 * - Photos in a folder go in natural order: 1, 2, 10.
 */

/** Comparison key of a folder / file name. */
export function nameKey(name: string): string {
  return name
    .normalize('NFC')
    .replace(/[‘’ʼ`´]/g, "'")
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('uk')
}

/** CP866, bytes 0x80–0xFF. */
const CP866_HIGH =
  'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ' +
  'абвгдежзийклмноп' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'рстуфхцчшщъыьэюя' +
  'ЁёЄєЇїЎў°∙·√№¤■ '

export function decodeCp866(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += b < 0x80 ? String.fromCharCode(b) : CP866_HIGH[b - 0x80]
  return s
}

const utf8Strict = new TextDecoder('utf-8', { fatal: true })

function tryUtf8(bytes: Uint8Array): string | null {
  try {
    return utf8Strict.decode(bytes)
  } catch {
    return null
  }
}

/** Info-ZIP Unicode Path (0x7075): version 1, crc32 of the raw name, UTF-8 name. */
function unicodePathExtra(extra: { id: number; data: Buffer }[] | undefined): string | null {
  const f = extra?.find((e) => e.id === 0x7075)
  if (!f || f.data.length < 5 || f.data[0] !== 1) return null
  return tryUtf8(f.data.subarray(5))
}

export type EntryNameSource = 'utf8-flag' | 'unicode-extra' | 'utf8' | 'cp866'

/** Decoded entry name and how it was decoded. */
export function decodeEntryName(
  raw: Buffer,
  generalPurposeBitFlag: number,
  extraFields?: { id: number; data: Buffer }[],
): { name: string; source: EntryNameSource } {
  if (generalPurposeBitFlag & 0x800) {
    return { name: tryUtf8(raw) ?? raw.toString('utf8'), source: 'utf8-flag' }
  }
  const extra = unicodePathExtra(extraFields)
  if (extra != null) return { name: extra, source: 'unicode-extra' }
  const ascii = raw.every((b) => b < 0x80)
  const utf = tryUtf8(raw)
  if (utf != null && !ascii) return { name: utf, source: 'utf8' }
  if (ascii) return { name: raw.toString('latin1'), source: 'utf8' }
  return { name: decodeCp866(raw), source: 'cp866' }
}

/** Why an entry path is unsafe, or null. Checked on the raw decoded name. */
export function unsafePathReason(name: string): string | null {
  if (name.includes('\\')) return 'зворотна коса риска в імені'
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return 'абсолютний шлях'
  if (name.includes('\u0000')) return 'недопустимий символ в імені'
  if (name.split('/').some((seg) => seg === '..')) return 'вихід за межі папки («..»)'
  return null
}

const SERVICE_FILES = new Set([
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  'ehthumbs.db',
  '.localized',
])

/** A service entry of macOS / Windows — skipped without an error. */
export function isServiceEntry(segments: string[]): boolean {
  if (segments.some((s) => s === '__MACOSX')) return true
  const base = segments[segments.length - 1] ?? ''
  return base.startsWith('._') || SERVICE_FILES.has(base.toLowerCase())
}

const collator = new Intl.Collator('uk', { numeric: true, sensitivity: 'base' })

/** Natural order of file names: «1», «2», «10», «IMG_2», «IMG_10». */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a.normalize('NFC'), b.normalize('NFC')) || (a < b ? -1 : a > b ? 1 : 0)
}

/** The optional defects subfolder of a row folder (Р33). */
export const DEFECTS_FOLDER = 'дефекти'
