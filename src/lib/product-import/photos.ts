import { rm } from 'node:fs/promises'

import type { Payload } from 'payload'
import sharp from 'sharp'

import { readArchiveEntry } from './archive'
import { freeBytes, uploadPath } from './dir'
import { IMPORT_LIMITS } from './limits'
import { pool } from './service'
import { sniffKind } from './sniff'

/**
 * Photo queue of «Імпорт товарів» (batch 26, session 26.2b, ARCH §9): every
 * photo of a created draft is read from its archive as a stream (never
 * unpacked to disk), checked by its bytes, rotated by EXIF, shrunk to 2560 px,
 * written as JPEG q85 without metadata (EXIF, geolocation gone) and saved as
 * `media` (`imp-<batch>-<row>-<n>.jpg`, so a repeat after a restart finds it);
 * Payload cuts `thumb/card/gallery`. Then the product gets it: main first,
 * extras in the folder's order, defects into «Фото дефектів». At most
 * {@link IMPORT_LIMITS.photoConcurrency} at once; a photo is retried up to 3
 * times. A restart of the worker puts photos «in work» back into the queue.
 */

type Say = (level: 'info' | 'warn' | 'error', msg: string) => void

const MAX_SIDE = 2560
const QUALITY = 85
const ATTEMPTS = 3
/** A photo «in work» longer than this was cut by a restart — queued again. */
const STALE_MS = 15 * 60_000

type Claimed = {
  id: number
  batch_id: number
  row_id: number | null
  product_id: number | null
  upload_id: number | null
  entry_name: string
  role: 'main' | 'extra' | 'defect'
  order: string | null
  attempts: string
}

class PhotoRefused extends Error {}

/** On worker start: photos left «in work» by the previous process go back to the queue. */
export async function requeueInterruptedPhotos(payload: Payload): Promise<number> {
  const r = await pool(payload).query(
    `UPDATE import_photos SET state = 'queued', updated_at = now() WHERE state = 'processing'`,
  )
  return r.rowCount ?? 0
}

async function claim(payload: Payload, n: number): Promise<Claimed[]> {
  const r = await pool(payload).query<Claimed>(
    `UPDATE import_photos SET state = 'processing', attempts = coalesce(attempts, 0) + 1,
       updated_at = now()
     WHERE id IN (
       SELECT id FROM import_photos
       WHERE state = 'queued'
          OR (state = 'processing' AND updated_at < now() - ($2 || ' milliseconds')::interval)
       ORDER BY batch_id, row_id, (role <> 'main'), role, "order", id
       LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id, batch_id, row_id, product_id, upload_id, entry_name, role, "order", attempts`,
    [n, String(STALE_MS)],
  )
  return r.rows
}

/** Re-encode one photo: EXIF rotation, ≤ 2560 px, JPEG q85, no metadata. */
export async function reencodeImportPhoto(input: Buffer): Promise<Buffer> {
  return sharp(input, { failOn: 'error', limitInputPixels: IMPORT_LIMITS.photoPixels })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: QUALITY, mozjpeg: true })
    .toBuffer()
}

function fileName(p: Claimed): string {
  const n = Number(p.order ?? 0) + 1
  const tag = p.role === 'defect' ? `d${n}` : String(n)
  return `imp-${p.batch_id}-${p.row_id ?? 0}-${tag}.jpg`
}

async function mediaFor(payload: Payload, p: Claimed, alt: string): Promise<number> {
  const name = fileName(p)
  const existing = await payload.find({
    collection: 'media',
    where: { filename: { equals: name } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (existing.docs[0]) return existing.docs[0].id
  if (p.upload_id == null) throw new PhotoRefused('Архів не знайдено.')
  const file = uploadPath(p.batch_id, p.upload_id)
  let bytes: Buffer | null
  try {
    bytes = await readArchiveEntry(file, p.entry_name)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      throw new PhotoRefused('Архів уже видалено з сервера.')
    throw e
  }
  if (!bytes) throw new PhotoRefused('Файл не знайдено в архіві.')
  const kind = sniffKind(bytes.subarray(0, 16))
  if (kind === 'heic') throw new PhotoRefused('Фото у форматі HEIC — експортуйте в JPEG.')
  if (kind !== 'jpeg' && kind !== 'png' && kind !== 'webp')
    throw new PhotoRefused('Це не фото JPEG, PNG або WebP.')
  let jpeg: Buffer
  try {
    jpeg = await reencodeImportPhoto(bytes)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    throw new PhotoRefused(
      /pixel limit|exceeds/i.test(msg)
        ? 'Фото завелике (понад 60 Мп).'
        : 'Фото пошкоджене — не вдалося прочитати.',
    )
  }
  const created = await payload.create({
    collection: 'media',
    data: { alt: alt || 'Фото деталі' },
    file: { data: jpeg, mimetype: 'image/jpeg', name, size: jpeg.length },
    locale: 'uk',
    overrideAccess: true,
  })
  return created.id
}

/**
 * Mark the photo done and give the product all of its done photos, in order,
 * under a lock of the row (two photos of one product never overwrite each
 * other's list). Photos added to the card by hand stay, after the imported ones.
 */
async function attach(payload: Payload, p: Claimed, mediaId: number): Promise<void> {
  const client = await pool(payload).connect()
  try {
    await client.query('BEGIN')
    if (p.row_id != null)
      await client.query('SELECT 1 FROM import_rows WHERE id = $1 FOR UPDATE', [p.row_id])
    await client.query(
      `UPDATE import_photos SET state = 'done', media_id = $2, error = NULL, updated_at = now()
       WHERE id = $1`,
      [p.id, mediaId],
    )
    if (p.product_id != null) {
      const ours = await client.query<{ role: string; media_id: number }>(
        `SELECT role, media_id FROM import_photos
         WHERE product_id = $1 AND state = 'done' AND media_id IS NOT NULL
         ORDER BY (role <> 'main'), "order", id`,
        [p.product_id],
      )
      const product = await payload
        .findByID({ collection: 'products', id: p.product_id, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (product) {
        const ids = (v: unknown) =>
          ((v as (number | { id: number })[] | null | undefined) ?? []).map((x) =>
            typeof x === 'object' ? x.id : x,
          )
        const mine = new Set(ours.rows.map((r) => r.media_id))
        const photos = ours.rows.filter((r) => r.role !== 'defect').map((r) => r.media_id)
        const defects = ours.rows.filter((r) => r.role === 'defect').map((r) => r.media_id)
        await payload.update({
          collection: 'products',
          id: p.product_id,
          data: {
            photos: [...photos, ...ids(product.photos).filter((x) => !mine.has(x))],
            defectPhotos: [...defects, ...ids(product.defectPhotos).filter((x) => !mine.has(x))],
          },
          depth: 0,
          overrideAccess: true,
        })
      }
    }
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
}

async function fail(payload: Payload, p: Claimed, text: string, final: boolean): Promise<void> {
  await pool(payload).query(
    `UPDATE import_photos SET state = $2, error = $3, updated_at = now() WHERE id = $1`,
    [p.id, final ? 'error' : 'queued', text.slice(0, 300)],
  )
}

async function processOne(payload: Payload, p: Claimed, say: Say): Promise<void> {
  try {
    if (p.product_id == null) return await fail(payload, p, 'Товар видалено.', true)
    const product = await pool(payload).query<{ name: string | null }>(
      `SELECT l.name FROM products p
       LEFT JOIN products_locales l ON l._parent_id = p.id AND l._locale = 'uk'
       WHERE p.id = $1`,
      [p.product_id],
    )
    if (!product.rows[0]) return await fail(payload, p, 'Товар видалено.', true)
    const mediaId = await mediaFor(payload, p, product.rows[0].name ?? '')
    await attach(payload, p, mediaId)
  } catch (e) {
    if (e instanceof PhotoRefused) return fail(payload, p, e.message, true)
    say('warn', `photo ${p.id} (batch ${p.batch_id}) failed: ${String(e)}`)
    const final = Number(p.attempts) >= ATTEMPTS
    await fail(payload, p, final ? 'Не вдалося обробити фото.' : String(e), final)
  }
}

/**
 * One pass of the queue: up to `IMPORT_LIMITS.photoConcurrency` photos at once,
 * for up to `budgetMs`. Returns how many photos were handled.
 */
export async function processPhotoQueue(
  payload: Payload,
  say: Say,
  budgetMs = 20_000,
): Promise<number> {
  const started = Date.now()
  let n = 0
  while (Date.now() - started < budgetMs) {
    if ((await freeBytes()) < IMPORT_LIMITS.freeForPhotosBytes) {
      say('warn', 'photos paused: less than 2 GB free on the import volume')
      break
    }
    const batch = await claim(payload, IMPORT_LIMITS.photoConcurrency)
    if (!batch.length) break
    await Promise.all(batch.map((p) => processOne(payload, p, say)))
    n += batch.length
  }
  return n
}

/**
 * Archives are kept until every photo of their batch is handled and the batch
 * is no longer active; then removed (the table stays — the result table is
 * made from it, ARCH §9).
 */
export async function cleanArchives(payload: Payload): Promise<number> {
  const db = pool(payload)
  const r = await db.query<{ id: number; batch_id: number }>(
    `UPDATE import_uploads u SET file_removed = true, updated_at = now()
     WHERE u.kind = 'archive' AND NOT u.file_removed
       AND EXISTS (SELECT 1 FROM import_batches b WHERE b.id = u.batch_id AND NOT b.active)
       AND NOT EXISTS (SELECT 1 FROM import_photos p
                       WHERE p.batch_id = u.batch_id AND p.state IN ('queued', 'processing'))
     RETURNING u.id, u.batch_id`,
  )
  for (const u of r.rows) await rm(uploadPath(u.batch_id, u.id), { force: true })
  return r.rows.length
}
