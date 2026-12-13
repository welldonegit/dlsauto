import { createHash } from 'node:crypto'
import { access, open as openFile, rm } from 'node:fs/promises'

import type { Payload } from 'payload'
import type { Pool, PoolClient } from 'pg'

import { ensureBatchDir, freeBytes, removeBatchDir, uploadPath } from './dir'
import { IMPORT_LIMITS } from './limits'

/**
 * Server side of «Імпорт товарів», session 26.1 (ARCH §4.5, §5, §9): the batch
 * and its «one active import» lock, chunked uploads with resume, removal of a
 * file, cancel and «завис». All state is in the DB (the page only shows it);
 * the bytes are in IMPORT_DIR. The worker checks a file once all its bytes are
 * in (`src/worker/product-import.ts`). Raw SQL under row locks: a part is
 * written to disk while its upload row is locked, so two tabs can never write
 * the same file at once.
 */

export class ImportError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

export type ImportUser = { id: number | string; role?: string | null }

export const isImportStaff = (u: ImportUser | null | undefined): u is ImportUser =>
  u?.role === 'admin' || u?.role === 'manager'

export const pool = (payload: Payload): Pool => (payload.db as unknown as { pool: Pool }).pool

async function tx<T>(payload: Payload, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool(payload).connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
}

type BatchRow = {
  id: number
  status: string
  active: boolean
  author_id: number | null
  last_activity_at: Date | null
}

type UploadRow = {
  id: number
  batch_id: number
  kind: 'table' | 'archive'
  file_name: string
  size: string
  last_modified: string | null
  head_sha256: string | null
  received_bytes: string
  state: string
  reject_reason: string | null
}

const GB = 1024 ** 3
const fmtSize = (n: number) =>
  n >= GB ? `${(n / GB).toFixed(1)} ГБ` : `${Math.ceil(n / (1024 * 1024))} МБ`

/** The active batch, if any. */
export async function activeBatchId(payload: Payload): Promise<number | null> {
  const r = await pool(payload).query<{ id: number }>(
    'SELECT id FROM import_batches WHERE active LIMIT 1',
  )
  return r.rows[0]?.id ?? null
}

/**
 * Start a batch. Only one may be active: the partial unique index refuses a
 * second one even when two tabs press the button at the same moment.
 */
export async function startBatch(payload: Payload, user: ImportUser): Promise<number> {
  const existing = await activeBatchId(payload)
  if (existing)
    throw new ImportError('Інший імпорт ще не завершено.', 409, { activeBatch: existing })
  try {
    const r = await pool(payload).query<{ id: number }>(
      `INSERT INTO import_batches (status, active, author_id, new_arrivals, last_activity_at)
       VALUES ('uploading', true, $1, true, now()) RETURNING id`,
      [Number(user.id)],
    )
    const id = r.rows[0].id
    await ensureBatchDir(id)
    return id
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      const id = await activeBatchId(payload)
      throw new ImportError('Інший імпорт ще не завершено.', 409, { activeBatch: id })
    }
    throw e
  }
}

async function lockBatch(c: PoolClient, batchId: number): Promise<BatchRow> {
  const r = await c.query<BatchRow>('SELECT * FROM import_batches WHERE id = $1 FOR UPDATE', [
    batchId,
  ])
  const b = r.rows[0]
  if (!b) throw new ImportError('Партію не знайдено.', 404)
  return b
}

function assertUploading(b: BatchRow): void {
  if (b.status !== 'uploading' || !b.active)
    throw new ImportError('Партія вже не приймає файли.', 409)
}

export type UploadInput = {
  kind: 'table' | 'archive'
  fileName: string
  size: number
  lastModified: number | null
  headSha256: string
  /** Continue this upload (the page asked for «Продовжити»). */
  resumeId?: number | null
}

const sameFile = (u: UploadRow, f: UploadInput) =>
  u.file_name === f.fileName &&
  Number(u.size) === f.size &&
  (u.last_modified == null ||
    f.lastModified == null ||
    Number(u.last_modified) === f.lastModified) &&
  u.head_sha256 === f.headSha256

/**
 * Register a file of the batch, or find the unfinished upload of the same file
 * (closed page → the same file picked again → resume from the received part).
 */
export async function registerUpload(
  payload: Payload,
  batchId: number,
  f: UploadInput,
): Promise<{ id: number; receivedBytes: number; resumed: boolean }> {
  const L = IMPORT_LIMITS
  if (!/^[0-9a-f]{64}$/.test(f.headSha256)) throw new ImportError('Немає відбитка файлу.')
  if (!Number.isSafeInteger(f.size) || f.size <= 0) throw new ImportError('Порожній файл.')
  if (f.kind === 'table' && f.size > L.tableBytes)
    throw new ImportError(`Таблиця більша за ${fmtSize(L.tableBytes)}.`)
  if (f.kind === 'archive' && f.size > L.archiveBytes)
    throw new ImportError(`Архів більший за ${fmtSize(L.archiveBytes)}. Розділіть на кілька.`)
  const name = f.fileName.normalize('NFC').slice(0, 255)

  const result = await tx(payload, async (c) => {
    const batch = await lockBatch(c, batchId)
    assertUploading(batch)
    const r = await c.query<UploadRow>(
      `SELECT * FROM import_uploads WHERE batch_id = $1 AND state <> 'rejected' ORDER BY id`,
      [batchId],
    )
    const same = r.rows.filter((u) => u.kind === f.kind)
    if (f.resumeId != null) {
      const u = r.rows.find((x) => x.id === f.resumeId)
      if (!u) throw new ImportError('Файл не знайдено в партії.', 404)
      if (!sameFile(u, { ...f, fileName: name }))
        throw new ImportError('Це інший файл. Виберіть той самий файл, що завантажувався.')
      if (u.state !== 'uploading') throw new ImportError('Цей файл уже завантажено.', 409)
      return { id: u.id, receivedBytes: Number(u.received_bytes), resumed: true }
    }
    const match = same.find((u) => sameFile(u, { ...f, fileName: name }))
    if (match) {
      if (match.state !== 'uploading') throw new ImportError('Цей файл уже завантажено.', 409)
      return { id: match.id, receivedBytes: Number(match.received_bytes), resumed: true }
    }
    if (f.kind === 'table' && same.length > 0)
      throw new ImportError('Таблицю вже додано. Видаліть її, щоб завантажити іншу.', 409)
    if (f.kind === 'archive') {
      if (same.length >= L.archivesPerBatch)
        throw new ImportError(`У партії вже ${L.archivesPerBatch} архіви — більше не можна.`, 409)
      const total = same.reduce((s, u) => s + Number(u.size), 0) + f.size
      if (total > L.archivesTotalBytes)
        throw new ImportError(`Разом архіви партії більші за ${fmtSize(L.archivesTotalBytes)}.`)
    }
    const ins = await c.query<{ id: number }>(
      `INSERT INTO import_uploads (batch_id, kind, file_name, size, last_modified, head_sha256, received_bytes, state)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'uploading') RETURNING id`,
      [batchId, f.kind, name, f.size, f.lastModified, f.headSha256],
    )
    await c.query('UPDATE import_batches SET last_activity_at = now() WHERE id = $1', [batchId])
    return { id: ins.rows[0].id, receivedBytes: 0, resumed: false }
  })

  const free = await freeBytes()
  if (free < f.size - result.receivedBytes + L.freeReserveBytes) {
    if (!result.resumed) await deleteUploadRow(payload, result.id)
    throw new ImportError(
      `Мало місця на сервері (вільно ${fmtSize(free)}). Зверніться до адміністратора.`,
      507,
    )
  }
  await ensureBatchDir(batchId)
  return result
}

async function deleteUploadRow(payload: Payload, uploadId: number): Promise<void> {
  await pool(payload).query('DELETE FROM import_uploads WHERE id = $1', [uploadId])
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  )

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

async function readRange(file: string, offset: number, length: number): Promise<Buffer> {
  const fh = await openFile(file, 'r')
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await fh.read(buf, 0, length, offset)
    return buf.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

/**
 * Write one part at `offset`. Accepted only at the received edge; a part that
 * was already accepted (same bytes — same sha256) is confirmed without a write;
 * anything else answers 409 with the received edge, and the page goes on from
 * there.
 */
export async function writeChunk(
  payload: Payload,
  uploadId: number,
  offset: number,
  bytes: Uint8Array,
  chunkSha256: string,
): Promise<{ receivedBytes: number; complete: boolean }> {
  if (bytes.length === 0) throw new ImportError('Порожня частина.')
  if (bytes.length > IMPORT_LIMITS.chunkBytes) throw new ImportError('Завелика частина.', 413)
  if (sha256(bytes) !== chunkSha256)
    throw new ImportError('Частину пошкоджено при передачі — повторіть.', 422)

  return tx(payload, async (c) => {
    const r = await c.query<UploadRow>('SELECT * FROM import_uploads WHERE id = $1 FOR UPDATE', [
      uploadId,
    ])
    const u = r.rows[0]
    if (!u) throw new ImportError('Файл не знайдено.', 404)
    const batch = await lockBatch(c, u.batch_id)
    assertUploading(batch)
    const size = Number(u.size)
    const received = Number(u.received_bytes)
    const file = uploadPath(u.batch_id, u.id)
    if (u.state !== 'uploading') return { receivedBytes: received, complete: true }
    if (offset + bytes.length > size) throw new ImportError('Частина виходить за розмір файлу.')
    if (offset < received) {
      if (offset + bytes.length <= received) {
        const onDisk = await readRange(file, offset, bytes.length)
        if (sha256(onDisk) === chunkSha256) return { receivedBytes: received, complete: false }
      }
      throw new ImportError('Частину вже прийнято.', 409, { receivedBytes: received })
    }
    if (offset > received)
      throw new ImportError('Пропущено частину.', 409, { receivedBytes: received })

    await ensureBatchDir(u.batch_id)
    if (received > 0 && !(await exists(file))) {
      // The bytes are gone (manual clean-up): start the file over.
      await c.query('UPDATE import_uploads SET received_bytes = 0 WHERE id = $1', [u.id])
      return { receivedBytes: 0, complete: false }
    }
    const fh = await openFile(file, received === 0 ? 'w' : 'r+')
    try {
      await fh.write(bytes, 0, bytes.length, offset)
      await fh.sync()
    } finally {
      await fh.close()
    }
    const next = received + bytes.length
    const complete = next === size
    await c.query(
      `UPDATE import_uploads SET received_bytes = $2, state = $3, updated_at = now() WHERE id = $1`,
      [u.id, next, complete ? 'received' : 'uploading'],
    )
    await c.query('UPDATE import_batches SET last_activity_at = now() WHERE id = $1', [u.batch_id])
    return { receivedBytes: next, complete }
  })
}

/** Remove a file of the batch while it still takes files (its rows go with a table). */
export async function removeUpload(payload: Payload, uploadId: number): Promise<void> {
  const batchId = await tx(payload, async (c) => {
    const r = await c.query<UploadRow>('SELECT * FROM import_uploads WHERE id = $1 FOR UPDATE', [
      uploadId,
    ])
    const u = r.rows[0]
    if (!u) throw new ImportError('Файл не знайдено.', 404)
    const batch = await lockBatch(c, u.batch_id)
    assertUploading(batch)
    if (u.state === 'checking')
      throw new ImportError('Файл саме перевіряється — спробуйте за хвилину.', 409)
    if (u.kind === 'table') await c.query('DELETE FROM import_rows WHERE batch_id = $1', [batch.id])
    if (u.kind === 'table')
      await c.query('UPDATE import_batches SET template = NULL WHERE id = $1', [batch.id])
    await c.query('DELETE FROM import_uploads WHERE id = $1', [u.id])
    await c.query('UPDATE import_batches SET last_activity_at = now() WHERE id = $1', [batch.id])
    return u.batch_id
  })
  await rm(uploadPath(batchId, uploadId), { force: true })
}

/** Who may cancel: the author or an admin (ARCH §4.5). */
export async function cancelBatch(
  payload: Payload,
  user: ImportUser,
  batchId: number,
): Promise<void> {
  await tx(payload, async (c) => {
    const b = await lockBatch(c, batchId)
    if (!b.active) throw new ImportError('Партія вже не активна.', 409)
    if (user.role !== 'admin' && Number(b.author_id) !== Number(user.id))
      throw new ImportError('Скасувати може автор імпорту або адміністратор.', 403)
    await c.query(
      `UPDATE import_batches SET status = 'cancelled', active = false, cancelled_at = now(),
         cancelled_by_id = $2, last_activity_at = now() WHERE id = $1`,
      [batchId, Number(user.id)],
    )
    await c.query('UPDATE import_uploads SET file_removed = true WHERE batch_id = $1', [batchId])
    // The archives go now — photos not yet processed cannot be (26.2b). Drafts
    // already created stay; «Видалити чернетки партії» removes them.
    await c.query(
      `UPDATE import_photos SET state = 'error', error = 'Імпорт скасовано.', updated_at = now()
       WHERE batch_id = $1 AND state IN ('queued', 'processing')`,
      [batchId],
    )
  })
  // Files go at once; the worker repeats the removal if this one fails.
  await removeBatchDir(batchId)
}

/**
 * «Продовжити» for a stalled batch (admin): the activity clock restarts and a
 * check cut by a restart is queued again.
 */
export async function resumeStaleBatch(payload: Payload, batchId: number): Promise<void> {
  await tx(payload, async (c) => {
    const b = await lockBatch(c, batchId)
    if (!b.active) throw new ImportError('Партія вже не активна.', 409)
    await c.query(
      `UPDATE import_uploads SET state = 'received', check_started_at = NULL
       WHERE batch_id = $1 AND state = 'checking'`,
      [batchId],
    )
    await c.query('UPDATE import_batches SET last_activity_at = now() WHERE id = $1', [batchId])
  })
}

/** «Завис»: active, and no upload, check or user action for an hour. */
export function isStale(lastActivityAt: Date | string | null, now = Date.now()): boolean {
  if (!lastActivityAt) return true
  return now - new Date(lastActivityAt).getTime() > IMPORT_LIMITS.staleMs
}
