import { crc32, deflateRawSync, inflateRawSync } from 'zlib'

/**
 * Minimal ZIP reader/writer for .xlsx (STAGE_FEEDS_1), on the built-in `zlib`
 * only — no new dependency (the reader in `src/integrations/prom/xlsx.ts` does
 * the same for import). Entries are kept as their RAW compressed bytes, so a
 * file can be rewritten with only the changed parts re-compressed and every
 * other part carried over byte for byte. No zip64, no encryption, no spanning —
 * a Prom export is ~1 MB.
 */

export type ZipEntry = {
  name: string
  /** 0 = stored, 8 = deflate. */
  method: number
  /** General purpose flags from the central directory (utf-8 bit kept). */
  flags: number
  time: number
  date: number
  crc: number
  size: number
  /** Compressed bytes exactly as in the source archive. */
  data: Buffer
  externalAttr: number
  versionMadeBy: number
}

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50

/** Read every entry (central-directory order) with its raw compressed bytes. */
export function readZip(buf: Buffer): ZipEntry[] {
  const maxBack = Math.min(buf.length, 0x10000 + 22)
  let eocd = -1
  for (let i = buf.length - 22; i >= buf.length - maxBack && i >= 0; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('zip: EOCD not found (not an .xlsx file?)')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const out: ZipEntry[] = []
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('zip: bad central header')
    const versionMadeBy = buf.readUInt16LE(p + 4)
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const time = buf.readUInt16LE(p + 12)
    const date = buf.readUInt16LE(p + 14)
    const crc = buf.readUInt32LE(p + 16)
    const compSize = buf.readUInt32LE(p + 20)
    const size = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const externalAttr = buf.readUInt32LE(p + 38)
    const localOffset = buf.readUInt32LE(p + 42)
    if (compSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('zip: zip64 is not supported')
    }
    if (flags & 0x1) throw new Error('zip: encrypted entries are not supported')
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    if (buf.readUInt32LE(localOffset) !== SIG_LOCAL) throw new Error('zip: bad local header')
    const lNameLen = buf.readUInt16LE(localOffset + 26)
    const lExtraLen = buf.readUInt16LE(localOffset + 28)
    const start = localOffset + 30 + lNameLen + lExtraLen
    out.push({
      name,
      method,
      flags,
      time,
      date,
      crc,
      size,
      data: buf.subarray(start, start + compSize),
      externalAttr,
      versionMadeBy,
    })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

/** Uncompressed bytes of an entry. */
export function entryContent(e: ZipEntry): Buffer {
  if (e.method === 0) return Buffer.from(e.data)
  if (e.method === 8) return inflateRawSync(e.data)
  throw new Error(`zip: unsupported compression ${e.method} for ${e.name}`)
}

/** A copy of `e` carrying new content (deflated); name, time and attributes kept. */
export function withContent(e: ZipEntry, content: Buffer): ZipEntry {
  return {
    ...e,
    method: 8,
    crc: crc32(content) >>> 0,
    size: content.length,
    data: deflateRawSync(content),
  }
}

/** A brand-new entry (for files we generate). */
export function newEntry(name: string, content: Buffer, when = new Date()): ZipEntry {
  const time =
    (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2)
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()
  return withContent(
    {
      name,
      method: 8,
      flags: 0x0800, // names are UTF-8
      time,
      date,
      crc: 0,
      size: 0,
      data: Buffer.alloc(0),
      externalAttr: 0,
      versionMadeBy: 20,
    },
    content,
  )
}

/** Write entries into a ZIP (local headers carry sizes; no data descriptors). */
export function writeZip(entries: ZipEntry[]): Buffer {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8')
    const flags = e.flags & ~0x0008 // sizes are in the local header now
    const local = Buffer.alloc(30)
    local.writeUInt32LE(SIG_LOCAL, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(e.method, 8)
    local.writeUInt16LE(e.time, 10)
    local.writeUInt16LE(e.date, 12)
    local.writeUInt32LE(e.crc >>> 0, 14)
    local.writeUInt32LE(e.data.length, 18)
    local.writeUInt32LE(e.size, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, e.data)

    const c = Buffer.alloc(46)
    c.writeUInt32LE(SIG_CENTRAL, 0)
    c.writeUInt16LE(e.versionMadeBy, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt16LE(flags, 8)
    c.writeUInt16LE(e.method, 10)
    c.writeUInt16LE(e.time, 12)
    c.writeUInt16LE(e.date, 14)
    c.writeUInt32LE(e.crc >>> 0, 16)
    c.writeUInt32LE(e.data.length, 20)
    c.writeUInt32LE(e.size, 24)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt32LE(e.externalAttr >>> 0, 38)
    c.writeUInt32LE(offset, 42)
    central.push(c, name)

    offset += local.length + name.length + e.data.length
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(SIG_EOCD, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, ...central, eocd])
}
