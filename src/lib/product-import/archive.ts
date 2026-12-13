import { createReadStream } from 'node:fs'
import { open as openFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

import yauzl from 'yauzl'

import { IMPORT_LIMITS } from './limits'
import { decodeEntryName, isServiceEntry, unsafePathReason, type EntryNameSource } from './names'
import { SNIFF_BYTES, sniffKind, type FileKind } from './sniff'

/**
 * Check a photo archive of an import batch and list its contents (batch 26,
 * ARCH §6, §8, §9). Nothing is unpacked to disk: the central directory is read
 * with yauzl, each file's first bytes are read from its stream to tell what it
 * really is. The whole archive is refused on an unsafe path, a symbolic link,
 * encryption, a nested archive, or any limit; HEIC and non-image files are kept
 * in the list with their kind — they become photo errors of their rows (26.2).
 * The declared sizes are trusted for the limits because yauzl checks them
 * against the actual bytes when a file is read (`validateEntrySizes`).
 */

export type ArchiveFile = {
  /** Decoded path inside the archive, NFC, «/»-separated. */
  path: string
  size: number
  kind: FileKind
}

export type ArchiveCatalog = {
  files: ArchiveFile[]
  /** Skipped service entries (macOS / Windows), for the report. */
  skipped: string[]
  /** How names were decoded (cp866 → made on Windows). */
  encodings: Partial<Record<EntryNameSource, number>>
}

export type ArchiveCheck =
  | { ok: true; catalog: ArchiveCatalog; entries: number; unpackedBytes: number }
  | { ok: false; reason: string }

export class ArchiveRefused extends Error {}

/** What the batch already holds in its other archives (batch-wide limits). */
export type BatchUsage = { entries: number; unpackedBytes: number }

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(
      file,
      {
        lazyEntries: true,
        autoClose: false,
        decodeStrings: false,
        validateEntrySizes: true,
        strictFileNames: false,
      },
      (err, zip) => (err || !zip ? reject(err ?? new Error('zip')) : resolve(zip)),
    ),
  )
}

/** The first `n` bytes of an entry, or fewer if the file is shorter. */
function readHead(zip: yauzl.ZipFile, entry: yauzl.Entry, n: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err ?? new Error('stream'))
      const parts: Buffer[] = []
      let got = 0
      let done = false
      const finish = () => {
        if (done) return
        done = true
        stream.destroy()
        resolve(Buffer.concat(parts).subarray(0, n))
      }
      stream.on('data', (chunk: Buffer) => {
        parts.push(chunk)
        got += chunk.length
        if (got >= n) finish()
      })
      stream.on('end', finish)
      stream.on('error', (e) => {
        if (!done) {
          done = true
          reject(e)
        }
      })
    })
  })
}

const isSymlink = (e: yauzl.Entry) =>
  e.versionMadeBy >> 8 === 3 && ((e.externalFileAttributes >>> 16) & 0o170000) === 0o120000

const mb = (n: number) => `${Math.round(n / (1024 * 1024))} МБ`

/** Read the first bytes of a file on disk. */
async function fileHead(file: string, n: number): Promise<Buffer> {
  const fh = await openFile(file, 'r')
  try {
    const buf = Buffer.alloc(n)
    const { bytesRead } = await fh.read(buf, 0, n, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

/** Check the archive at `file` against the rules; `usage` — the batch's other archives. */
export async function checkArchive(file: string, usage: BatchUsage): Promise<ArchiveCheck> {
  let zip: yauzl.ZipFile
  try {
    zip = await openZip(file)
  } catch {
    const head = await fileHead(file, SNIFF_BYTES)
    const kind = sniffKind(head)
    return {
      ok: false,
      reason:
        kind === 'archive'
          ? 'Архів не у форматі ZIP (RAR, 7z…). Збережіть архів як ZIP.'
          : 'Файл пошкоджений або не є ZIP-архівом.',
    }
  }
  try {
    return await walk(zip, usage)
  } catch (e) {
    if (e instanceof ArchiveRefused) return { ok: false, reason: e.message }
    return { ok: false, reason: `Архів не читається: ${(e as Error).message}` }
  } finally {
    zip.close()
  }
}

function walk(zip: yauzl.ZipFile, usage: BatchUsage): Promise<ArchiveCheck> {
  const L = IMPORT_LIMITS
  if (usage.entries + zip.entryCount > L.entriesPerBatch) {
    return Promise.resolve({
      ok: false,
      reason: `Забагато файлів: ${zip.entryCount} в архіві, разом у партії понад ${L.entriesPerBatch}.`,
    })
  }
  const catalog: ArchiveCatalog = { files: [], skipped: [], encodings: {} }
  let unpacked = 0

  return new Promise((resolve, reject) => {
    const fail = (e: unknown) => reject(e)
    zip.on('error', fail)
    zip.on('end', () =>
      resolve({ ok: true, catalog, entries: zip.entryCount, unpackedBytes: unpacked }),
    )
    zip.on('entry', (entry: yauzl.Entry) => {
      void onEntry(entry).then(() => zip.readEntry(), fail)
    })

    async function onEntry(entry: yauzl.Entry): Promise<void> {
      const { name: rawName, source } = decodeEntryName(
        entry.fileNameRaw,
        entry.generalPurposeBitFlag,
        entry.extraFields,
      )
      const name = rawName.normalize('NFC')
      const unsafe = unsafePathReason(name)
      if (unsafe) throw new ArchiveRefused(`Небезпечний шлях «${name}»: ${unsafe}.`)
      if (isSymlink(entry)) throw new ArchiveRefused(`Символічне посилання «${name}» в архіві.`)
      const segments = name.split('/').filter((s) => s !== '' && s !== '.')
      const isDir = name.endsWith('/')
      if (isDir || segments.length === 0) return
      if (isServiceEntry(segments)) {
        catalog.skipped.push(name)
        return
      }
      if (entry.generalPurposeBitFlag & 0x1)
        throw new ArchiveRefused(`Архів захищено паролем («${name}»). Збережіть без пароля.`)
      catalog.encodings[source] = (catalog.encodings[source] ?? 0) + 1

      const size = entry.uncompressedSize
      if (size > L.entryUnpackedBytes)
        throw new ArchiveRefused(`Файл «${name}» більший за ${mb(L.entryUnpackedBytes)}.`)
      if (size > 1024 * 1024 && size / Math.max(entry.compressedSize, 1) > L.maxRatio)
        throw new ArchiveRefused(`Файл «${name}» підозріло сильно стиснутий — архів відхилено.`)
      unpacked += size
      if (usage.unpackedBytes + unpacked > L.unpackedTotalBytes)
        throw new ArchiveRefused(
          `Після розпакування архіви партії перевищують ${mb(L.unpackedTotalBytes)}.`,
        )

      let kind: FileKind = 'other'
      if (size > 0) {
        if (!entry.canDecodeFileData())
          throw new ArchiveRefused(`Файл «${name}» стиснуто непідтримуваним способом.`)
        kind = sniffKind(await readHead(zip, entry, SNIFF_BYTES))
      }
      if (kind === 'archive')
        throw new ArchiveRefused(`Вкладений архів «${name}». Розпакуйте його в основний архів.`)
      catalog.files.push({ path: segments.join('/'), size, kind })
    }

    zip.readEntry()
  })
}

/** Full sha256 of a file, streamed. */
export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(file)
      .on('data', (c) => h.update(c))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject)
  })
}

/**
 * Bytes of one file of an archive, by its decoded path as listed in the
 * catalog (§8). Streamed out of the zip into memory — never written to disk;
 * yauzl checks the CRC and the declared size. Null when the path is not there.
 */
export async function readArchiveEntry(
  file: string,
  path: string,
  maxBytes = IMPORT_LIMITS.entryUnpackedBytes,
): Promise<Buffer | null> {
  const zip = await openZip(file)
  try {
    return await new Promise<Buffer | null>((resolve, reject) => {
      let settled = false
      const done = (v: Buffer | null) => {
        if (!settled) {
          settled = true
          resolve(v)
        }
      }
      const fail = (e: unknown) => {
        if (!settled) {
          settled = true
          reject(e)
        }
      }
      zip.on('error', fail)
      zip.on('end', () => done(null))
      zip.on('entry', (entry: yauzl.Entry) => {
        const { name: rawName } = decodeEntryName(
          entry.fileNameRaw,
          entry.generalPurposeBitFlag,
          entry.extraFields,
        )
        const segments = rawName
          .normalize('NFC')
          .split('/')
          .filter((s) => s !== '' && s !== '.')
        if (rawName.endsWith('/') || segments.join('/') !== path) return zip.readEntry()
        if (entry.uncompressedSize > maxBytes) return fail(new Error('entry too large'))
        zip.openReadStream(entry, (err, stream) => {
          if (err || !stream) return fail(err ?? new Error('stream'))
          const parts: Buffer[] = []
          let got = 0
          stream.on('data', (c: Buffer) => {
            got += c.length
            if (got > maxBytes) {
              stream.destroy()
              return fail(new Error('entry too large'))
            }
            parts.push(c)
          })
          stream.on('end', () => done(Buffer.concat(parts)))
          stream.on('error', fail)
        })
      })
      zip.readEntry()
    })
  } finally {
    zip.close()
  }
}
