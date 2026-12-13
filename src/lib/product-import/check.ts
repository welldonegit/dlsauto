import { readFile, rm } from 'node:fs/promises'

import type { Payload } from 'payload'

import { checkArchive, sha256File } from './archive'
import { removeBatchDir, uploadPath } from './dir'
import { IMPORT_LIMITS } from './limits'
import { pool } from './service'
import { readImportTable } from './table'

/**
 * Worker side of session 26.1: check a fully received file (ARCH §5, §9) and
 * the clean-up. One file per call, claimed with `FOR UPDATE SKIP LOCKED`; a
 * check cut by a restart (`checking` for over 15 min) is claimed again, so a
 * restart of the worker never loses a file.
 */

type Claimed = { id: number; batch_id: number; kind: 'table' | 'archive'; size: string }

async function claim(payload: Payload): Promise<Claimed | null> {
  const r = await pool(payload).query<Claimed>(
    `UPDATE import_uploads SET state = 'checking', check_started_at = now()
     WHERE id = (
       SELECT u.id FROM import_uploads u JOIN import_batches b ON b.id = u.batch_id
       WHERE b.active AND (u.state = 'received'
         OR (u.state = 'checking' AND u.check_started_at < now() - ($1 || ' milliseconds')::interval))
       ORDER BY u.id LIMIT 1 FOR UPDATE OF u SKIP LOCKED)
     RETURNING id, batch_id, kind, size`,
    [String(IMPORT_LIMITS.checkTimeoutMs)],
  )
  return r.rows[0] ?? null
}

/** Finish a check unless the batch was cancelled meanwhile. */
async function finish(
  payload: Payload,
  u: Claimed,
  set: Record<string, unknown>,
): Promise<boolean> {
  const cols = Object.keys(set)
  const values = Object.values(set)
  const assign = cols.map((c, i) => `${c} = $${i + 2}`).join(', ')
  const r = await pool(payload).query(
    `UPDATE import_uploads SET ${assign}, updated_at = now()
     WHERE id = $1 AND state = 'checking'
       AND EXISTS (SELECT 1 FROM import_batches b WHERE b.id = batch_id AND b.active)`,
    [u.id, ...values],
  )
  await pool(payload).query('UPDATE import_batches SET last_activity_at = now() WHERE id = $1', [
    u.batch_id,
  ])
  return (r.rowCount ?? 0) > 0
}

async function reject(payload: Payload, u: Claimed, reason: string): Promise<void> {
  await finish(payload, u, { state: 'rejected', reject_reason: reason, file_removed: true })
  await rm(uploadPath(u.batch_id, u.id), { force: true })
}

async function checkTable(payload: Payload, u: Claimed, file: string): Promise<void> {
  const buf = await readFile(file)
  const read = readImportTable(buf)
  if (!read.ok) return reject(payload, u, read.reason)
  const sha = await sha256File(file)
  const client = await pool(payload).connect()
  try {
    await client.query('BEGIN')
    const b = await client.query<{ active: boolean }>(
      'SELECT active FROM import_batches WHERE id = $1 FOR UPDATE',
      [u.batch_id],
    )
    if (!b.rows[0]?.active) {
      await client.query('ROLLBACK')
      return
    }
    await client.query('DELETE FROM import_rows WHERE batch_id = $1', [u.batch_id])
    const BATCH = 200
    for (let i = 0; i < read.rows.length; i += BATCH) {
      const part = read.rows.slice(i, i + BATCH)
      const params: unknown[] = []
      const values = part.map((r, j) => {
        params.push(u.batch_id, r.sheet, r.rowNumber, JSON.stringify(r.raw))
        const k = j * 4
        return `($${k + 1}, $${k + 2}, $${k + 3}, $${k + 4}::jsonb)`
      })
      await client.query(
        `INSERT INTO import_rows (batch_id, sheet, row_number, raw) VALUES ${values.join(', ')}`,
        params,
      )
    }
    await client.query('UPDATE import_batches SET template = $2 WHERE id = $1', [
      u.batch_id,
      read.template,
    ])
    await client.query(
      `UPDATE import_uploads SET state = 'complete', sha256 = $2, catalog = $3::jsonb, updated_at = now()
       WHERE id = $1`,
      [
        u.id,
        sha,
        JSON.stringify({
          template: read.template,
          sheets: read.sheets.map((s) => ({ name: s.name, rows: s.rows, headers: s.headers })),
        }),
      ],
    )
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
}

async function checkArchiveUpload(payload: Payload, u: Claimed, file: string): Promise<void> {
  const usage = await pool(payload).query<{ entries: string | null; unpacked: string | null }>(
    `SELECT sum(entries) AS entries, sum(unpacked_bytes) AS unpacked FROM import_uploads
     WHERE batch_id = $1 AND kind = 'archive' AND state = 'complete' AND id <> $2`,
    [u.batch_id, u.id],
  )
  const res = await checkArchive(file, {
    entries: Number(usage.rows[0]?.entries ?? 0),
    unpackedBytes: Number(usage.rows[0]?.unpacked ?? 0),
  })
  if (!res.ok) return reject(payload, u, res.reason)
  const sha = await sha256File(file)
  await finish(payload, u, {
    state: 'complete',
    sha256: sha,
    catalog: JSON.stringify(res.catalog),
    entries: res.entries,
    unpacked_bytes: res.unpackedBytes,
  })
}

/** Check one received file. Returns false when there was nothing to do. */
export async function checkNextUpload(
  payload: Payload,
  log: (level: 'info' | 'warn' | 'error', msg: string) => void,
): Promise<boolean> {
  const u = await claim(payload)
  if (!u) return false
  const file = uploadPath(u.batch_id, u.id)
  try {
    if (u.kind === 'table') await checkTable(payload, u, file)
    else await checkArchiveUpload(payload, u, file)
    log('info', `batch ${u.batch_id}: ${u.kind} upload ${u.id} checked`)
  } catch (e) {
    log('error', `batch ${u.batch_id}: upload ${u.id} check failed: ${String(e)}`)
    await reject(payload, u, 'Файл не вдалося перевірити. Завантажте його ще раз.')
  }
  return true
}

/**
 * Clean-up: files of cancelled batches (the web removes them at once; this
 * repeats it), and unfinished uploads left for 48 h (ARCH §9).
 */
export async function cleanUpImports(payload: Payload): Promise<number> {
  const db = pool(payload)
  const abandoned = await db.query<{ id: number; batch_id: number }>(
    `UPDATE import_uploads SET state = 'rejected', file_removed = true,
       reject_reason = 'Завантаження не завершено за 48 годин.'
     WHERE state = 'uploading' AND updated_at < now() - ($1 || ' milliseconds')::interval
     RETURNING id, batch_id`,
    [String(IMPORT_LIMITS.abandonedUploadMs)],
  )
  for (const u of abandoned.rows) await rm(uploadPath(u.batch_id, u.id), { force: true })
  const cancelled = await db.query<{ id: number }>(
    `SELECT id FROM import_batches WHERE status = 'cancelled'
       AND cancelled_at > now() - interval '7 days'`,
  )
  for (const b of cancelled.rows) await removeBatchDir(b.id)
  return abandoned.rows.length
}
