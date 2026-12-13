import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

import { afterAll, describe, expect, it } from 'vitest'

import { checkArchive, type ArchiveCatalog } from './archive'
import { indexFolders, findRowFolder } from './folders'
import { IMPORT_LIMITS } from './limits'

/**
 * Archives built byte by byte, so every header field a real archive can carry
 * (UTF-8 flag, CP866 names, Unicode-path extra, Unix symlink, encryption) is
 * under the test's control.
 */
type E = {
  name: string | Buffer
  data?: Buffer
  utf8?: boolean
  deflate?: boolean
  /** Unix mode → external attributes (made by Unix). */
  mode?: number
  encrypted?: boolean
  extra?: Buffer
}

function zip(entries: E[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = typeof e.name === 'string' ? Buffer.from(e.name, 'utf8') : e.name
    const data = e.data ?? Buffer.alloc(0)
    const packed = e.deflate ? deflateRawSync(data) : data
    // Traditional encryption puts a 12-byte header before the data.
    const body = e.encrypted ? Buffer.concat([Buffer.alloc(12), packed]) : packed
    const crc = crc32(data)
    const flags = (e.utf8 ? 0x800 : 0) | (e.encrypted ? 0x1 : 0)
    const method = e.deflate ? 8 : 0
    const extra = e.extra ?? Buffer.alloc(0)
    const usize = data.length
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(flags, 6)
    lh.writeUInt16LE(method, 8)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(body.length, 18)
    lh.writeUInt32LE(usize, 22)
    lh.writeUInt16LE(name.length, 26)
    lh.writeUInt16LE(extra.length, 28)
    const local = Buffer.concat([lh, name, extra, body])
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(e.mode != null ? (3 << 8) | 20 : 20, 4)
    ch.writeUInt16LE(20, 6)
    ch.writeUInt16LE(flags, 8)
    ch.writeUInt16LE(method, 10)
    ch.writeUInt32LE(crc, 16)
    ch.writeUInt32LE(body.length, 20)
    ch.writeUInt32LE(usize, 24)
    ch.writeUInt16LE(name.length, 28)
    ch.writeUInt16LE(extra.length, 30)
    ch.writeUInt32LE(e.mode != null ? (e.mode << 16) >>> 0 : 0, 38)
    ch.writeUInt32LE(offset, 42)
    centrals.push(Buffer.concat([ch, name, extra]))
    locals.push(local)
    offset += local.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1,
])
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0, 0, 0, 0])
const HEIC = Buffer.from([
  0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0,
])
const ZIP_INSIDE = zip([{ name: 'x.jpg', data: JPEG }])

const dir = mkdtempSync(path.join(os.tmpdir(), 'dls-import-test-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let n = 0
function file(buf: Buffer): string {
  const p = path.join(dir, `a${++n}.zip`)
  writeFileSync(p, buf)
  return p
}
const none = { entries: 0, unpackedBytes: 0 }

async function ok(buf: Buffer): Promise<ArchiveCatalog> {
  const r = await checkArchive(file(buf), none)
  if (!r.ok) throw new Error(r.reason)
  return r.catalog
}
async function refused(buf: Buffer, usage = none): Promise<string> {
  const r = await checkArchive(file(buf), usage)
  if (r.ok) throw new Error('expected a refusal')
  return r.reason
}

describe('checkArchive', () => {
  it('lists photos with their real kind and skips macOS / Windows service files', async () => {
    const c = await ok(
      zip([
        { name: '1/', utf8: true },
        { name: '1/IMG_0001.jpg', data: JPEG, utf8: true, deflate: true },
        { name: '1/photo.HEIC', data: HEIC, utf8: true },
        { name: '1/notes.txt', data: Buffer.from('hello world, 16b'), utf8: true },
        { name: '__MACOSX/1/._IMG_0001.jpg', data: Buffer.from('x'), utf8: true },
        { name: '1/.DS_Store', data: Buffer.from('x'), utf8: true },
        { name: '1/Thumbs.db', data: Buffer.from('x'), utf8: true },
      ]),
    )
    expect(c.files).toEqual([
      { path: '1/IMG_0001.jpg', size: JPEG.length, kind: 'jpeg' },
      { path: '1/photo.HEIC', size: HEIC.length, kind: 'heic' },
      { path: '1/notes.txt', size: 16, kind: 'other' },
    ])
    expect(c.skipped).toHaveLength(3)
  })

  it('reads Cyrillic names: UTF-8 flag, Mac decomposed «й», Windows CP866, Unicode-path extra', async () => {
    const decomposed = 'Бампер-и\u0306'.normalize('NFD') // «й» as и + breve
    const cp866 = Buffer.from([0xa4, 0xa5, 0xe4, 0xa5, 0xaa, 0xe2, 0xa8]) // «дефекти»
    const extraName = Buffer.from('фара/1.jpg', 'utf8')
    const extra = Buffer.alloc(4 + 5 + extraName.length)
    extra.writeUInt16LE(0x7075, 0)
    extra.writeUInt16LE(5 + extraName.length, 2)
    extra.writeUInt8(1, 4)
    extraName.copy(extra, 9)
    const c = await ok(
      zip([
        { name: `${decomposed}/1.jpg`, data: JPEG, utf8: true },
        { name: Buffer.concat([Buffer.from('2/'), cp866, Buffer.from('/1.jpg')]), data: PNG },
        { name: Buffer.from('xx/1.jpg'), data: JPEG, extra },
      ]),
    )
    expect(c.files.map((f) => f.path)).toEqual(['Бампер-й/1.jpg', '2/дефекти/1.jpg', 'фара/1.jpg'])
    expect(c.encodings.cp866).toBe(1)
    const idx = indexFolders(c.files, null)
    expect(findRowFolder(idx, '  БАМПЕР-Й ')?.photos).toHaveLength(1)
    expect(findRowFolder(idx, '2')?.defects).toHaveLength(1)
  })

  it('refuses a path leaving the folder, an absolute path and a backslash', async () => {
    expect(await refused(zip([{ name: '../evil.jpg', data: JPEG }]))).toMatch(/«\.\.»/)
    expect(await refused(zip([{ name: '1/../../evil.jpg', data: JPEG }]))).toMatch(/«\.\.»/)
    expect(await refused(zip([{ name: '/etc/passwd', data: JPEG }]))).toMatch(/абсолютний/)
    expect(await refused(zip([{ name: 'C:/x.jpg', data: JPEG }]))).toMatch(/абсолютний/)
    expect(await refused(zip([{ name: '1\\..\\x.jpg', data: JPEG }]))).toMatch(/коса/)
  })

  it('refuses a symbolic link, a nested archive and an encrypted file', async () => {
    expect(
      await refused(
        zip([{ name: '1/link.jpg', data: Buffer.from('/etc/passwd'), mode: 0o120777 }]),
      ),
    ).toMatch(/Символічне/)
    expect(await refused(zip([{ name: '1/more.jpg', data: ZIP_INSIDE }]))).toMatch(/Вкладений/)
    expect(await refused(zip([{ name: '1/x.jpg', data: JPEG, encrypted: true }]))).toMatch(
      /паролем/,
    )
  })

  it('refuses limits: file size, compression ratio, batch entries and unpacked total', async () => {
    const big = IMPORT_LIMITS.entryUnpackedBytes + 1
    expect(
      await refused(zip([{ name: '1/big.jpg', data: Buffer.alloc(big), deflate: true }])),
    ).toMatch(/більший/)
    const bomb = Buffer.alloc(5 * 1024 * 1024)
    JPEG.copy(bomb)
    expect(await refused(zip([{ name: '1/bomb.jpg', data: bomb, deflate: true }]))).toMatch(
      /стиснутий/,
    )
    const two = zip([
      { name: '1/a.jpg', data: JPEG },
      { name: '1/b.jpg', data: JPEG },
    ])
    expect(
      await refused(two, { entries: IMPORT_LIMITS.entriesPerBatch - 1, unpackedBytes: 0 }),
    ).toMatch(/Забагато/)
    expect(
      await refused(two, { entries: 0, unpackedBytes: IMPORT_LIMITS.unpackedTotalBytes - 10 }),
    ).toMatch(/перевищують/)
  })

  it('refuses a non-zip with a hint', async () => {
    expect(await refused(Buffer.from('Rar!\u001a\u0007\u0000 some rar bytes'))).toMatch(/ZIP/)
    expect(await refused(Buffer.from('just text, not an archive at all'))).toMatch(/не є ZIP/)
  })
})
