/**
 * What a file is, by its first bytes — never by its name (batch 26, ARCH §9).
 * Images the import accepts (JPEG / PNG / WebP — the lead-photo sniffer), HEIC
 * (refused with «експортуйте в JPEG», В12) and archives, which must not be
 * nested inside an archive.
 */
import { sniffImageType } from '@/lib/leads/photos'

export type FileKind = 'jpeg' | 'png' | 'webp' | 'heic' | 'archive' | 'other'

const at = (b: Uint8Array, sig: number[], off = 0) =>
  b.length >= off + sig.length && sig.every((v, i) => b[off + i] === v)

const ascii = (b: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...b.subarray(from, Math.min(to, b.length)))

/** Bytes needed by {@link sniffKind}. */
export const SNIFF_BYTES = 16

export function sniffKind(b: Uint8Array): FileKind {
  const img = sniffImageType(b)
  if (img) return img
  // ISO-BMFF: size(4) 'ftyp' brand(4). HEIF/HEIC brands from iPhone and Mac.
  if (
    ascii(b, 4, 8) === 'ftyp' &&
    /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(ascii(b, 8, 12))
  )
    return 'heic'
  // zip (local header, empty, spanned), rar, 7z, gzip, bzip2, xz, zstd, tar-in-gzip is gzip.
  if (
    at(b, [0x50, 0x4b, 0x03, 0x04]) ||
    at(b, [0x50, 0x4b, 0x05, 0x06]) ||
    at(b, [0x50, 0x4b, 0x07, 0x08])
  )
    return 'archive'
  if (at(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return 'archive'
  if (at(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return 'archive'
  if (at(b, [0x1f, 0x8b])) return 'archive'
  if (at(b, [0x42, 0x5a, 0x68])) return 'archive'
  if (at(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return 'archive'
  if (at(b, [0x28, 0xb5, 0x2f, 0xfd])) return 'archive'
  return 'other'
}

/** An .xlsx is a zip whose first entry is an OOXML part; .xls is OLE2. */
export function isZipStart(b: Uint8Array): boolean {
  return at(b, [0x50, 0x4b, 0x03, 0x04])
}
export function isOle2(b: Uint8Array): boolean {
  return at(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
}
