import type { Payload } from 'payload'
import type { PoolClient } from 'pg'

import { analysisSignature } from './analyze'
import { ACTIONABLE_ROW_SQL } from './create'
import { ImportError, pool, type ImportUser } from './service'

/**
 * What the manager does with a checked batch (batch 26, session 26.2b, ARCH
 * §4.4, §4.5, В16): pick a type for a row whose type was not recognized,
 * switch «Нові надходження», confirm new products and updates — with separate
 * buttons, rows similar to recently imported ones only when ticked —, finish
 * the batch, remove its never-published drafts. The worker does the creation
 * (`create.ts`); here only the batch state changes, under a row lock.
 */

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

type LockedBatch = {
  id: number
  status: string
  active: boolean
  author_id: number | null
  totals: { analysis?: { sig: string } | null; recheck?: number } | null
}

async function lock(c: PoolClient, batchId: number): Promise<LockedBatch> {
  const r = await c.query<LockedBatch>(
    'SELECT id, status, active, author_id, totals FROM import_batches WHERE id = $1 FOR UPDATE',
    [batchId],
  )
  const b = r.rows[0]
  if (!b) throw new ImportError('Партію не знайдено.', 404)
  return b
}

/** In `uploading` the check must be fresh: no file in work, analysis for these files. */
async function assertChecked(c: PoolClient, b: LockedBatch): Promise<void> {
  const ups = await c.query<{
    id: number
    kind: 'table' | 'archive'
    state: string
    file_name: string
    catalog: unknown
  }>(
    `SELECT id, kind, state, file_name, NULL AS catalog FROM import_uploads
     WHERE batch_id = $1 AND state <> 'rejected' ORDER BY id`,
    [b.id],
  )
  if (ups.rows.some((u) => u.state !== 'complete'))
    throw new ImportError('Файли ще завантажуються або перевіряються.', 409)
  const sig = analysisSignature(ups.rows, b.totals?.recheck ?? 0)
  if (b.totals?.analysis?.sig !== sig)
    throw new ImportError('Перевірка ще не завершена — зачекайте кілька секунд.', 409)
}

/** «Нові надходження» (Р38) — before anything is created. */
export async function setNewArrivals(payload: Payload, batchId: number, on: boolean) {
  await tx(payload, async (c) => {
    const b = await lock(c, batchId)
    if (!b.active || b.status !== 'uploading')
      throw new ImportError('Після підтвердження змінити вже не можна.', 409)
    await c.query(
      'UPDATE import_batches SET new_arrivals = $2, last_activity_at = now() WHERE id = $1',
      [batchId, on],
    )
  })
}

/**
 * Type picked for a row whose type was not recognized (В16). Kept on the row
 * (`data.manualTypeId`) and applied by the next check, which this triggers.
 */
export async function setRowType(
  payload: Payload,
  batchId: number,
  rowId: number,
  typeId: number | null,
) {
  if (typeId != null) {
    const t = await pool(payload).query('SELECT 1 FROM part_types WHERE id = $1', [typeId])
    if (!t.rows.length) throw new ImportError('Тип не знайдено.', 404)
  }
  await tx(payload, async (c) => {
    const b = await lock(c, batchId)
    if (!b.active || b.status !== 'uploading')
      throw new ImportError('Після підтвердження змінити вже не можна.', 409)
    const r = await c.query(
      `UPDATE import_rows SET data = jsonb_set(coalesce(data, '{}'::jsonb), '{manualTypeId}', $3::jsonb),
         updated_at = now()
       WHERE id = $2 AND batch_id = $1 AND kind = 'new'`,
      [batchId, rowId, JSON.stringify(typeId)],
    )
    if (!r.rowCount) throw new ImportError('Рядок не знайдено.', 404)
    await c.query(
      `UPDATE import_batches
       SET totals = jsonb_set(coalesce(totals, '{}'::jsonb), '{recheck}',
             to_jsonb(coalesce((totals->>'recheck')::int, 0) + 1)),
           last_activity_at = now()
       WHERE id = $1`,
      [batchId],
    )
  })
}

/**
 * Confirm the new products («Створити чернетки») or the updates («Застосувати
 * оновлення»). New rows similar to recently imported ones go only if listed in
 * `similarRowIds`. Failed new rows are tried again. Updates without changes
 * are closed as «без змін». The batch goes to `creating` — the worker takes it.
 */
export async function confirmBatch(
  payload: Payload,
  batchId: number,
  kind: 'new' | 'update',
  similarRowIds: number[] = [],
): Promise<{ rows: number }> {
  return tx(payload, async (c) => {
    const b = await lock(c, batchId)
    if (!b.active || (b.status !== 'uploading' && b.status !== 'review'))
      throw new ImportError('Партія зараз не чекає підтвердження.', 409)
    if (b.status === 'uploading') await assertChecked(c, b)
    let n = 0
    if (kind === 'new') {
      const r = await c.query(
        `UPDATE import_rows r SET confirmed = true, outcome = NULL, outcome_text = NULL, updated_at = now()
         WHERE r.batch_id = $1 AND r.kind = 'new' AND ${ACTIONABLE_ROW_SQL}
           AND (r.similar_to IS NULL OR jsonb_array_length(r.similar_to) = 0 OR r.id = ANY($2::int[]))`,
        [batchId, similarRowIds],
      )
      n = r.rowCount ?? 0
    } else {
      await c.query(
        `UPDATE import_rows r SET outcome = 'unchanged', updated_at = now()
         WHERE r.batch_id = $1 AND r.kind = 'update' AND ${ACTIONABLE_ROW_SQL}
           AND coalesce(jsonb_array_length(r.diff), 0) = 0`,
        [batchId],
      )
      const r = await c.query(
        `UPDATE import_rows r SET confirmed = true, updated_at = now()
         WHERE r.batch_id = $1 AND r.kind = 'update' AND ${ACTIONABLE_ROW_SQL}`,
        [batchId],
      )
      n = r.rowCount ?? 0
    }
    if (!n) throw new ImportError('Немає рядків для цієї дії.', 409)
    await c.query(
      `UPDATE import_batches SET status = 'creating', last_activity_at = now(), updated_at = now()
       WHERE id = $1`,
      [batchId],
    )
    return { rows: n }
  })
}

/** «Завершити імпорт» after part of the rows was done: the lock is released. */
export async function finishBatch(payload: Payload, user: ImportUser, batchId: number) {
  await tx(payload, async (c) => {
    const b = await lock(c, batchId)
    if (!b.active || b.status !== 'review')
      throw new ImportError('Партію можна завершити лише після створення товарів.', 409)
    if (user.role !== 'admin' && Number(b.author_id) !== Number(user.id))
      throw new ImportError('Завершити може автор імпорту або адміністратор.', 403)
    await c.query(
      `UPDATE import_batches SET status = 'done', active = false, last_activity_at = now(),
         updated_at = now() WHERE id = $1`,
      [batchId],
    )
  })
}

/**
 * «Видалити чернетки партії»: products of this batch that are drafts, were
 * never published and are not linked with KeyCRM. Nothing else is touched —
 * not other batches, not products made any other way. Their imported photos
 * (media made by this batch for them) go too; queued photos are dropped.
 */
export async function deleteBatchDrafts(
  payload: Payload,
  batchId: number,
): Promise<{ deleted: number; kept: number; donors: number }> {
  const db = pool(payload)
  const b = await db.query<{ status: string }>('SELECT status FROM import_batches WHERE id = $1', [
    batchId,
  ])
  if (!b.rows[0]) throw new ImportError('Партію не знайдено.', 404)
  if (b.rows[0].status === 'creating')
    throw new ImportError('Товари ще створюються — зачекайте.', 409)
  const all = await db.query<{ id: number; deletable: boolean }>(
    `SELECT id, (lifecycle = 'draft' AND first_published_at IS NULL AND keycrm_offer_id IS NULL
                 AND keycrm_product_id IS NULL) AS deletable
     FROM products WHERE import_batch_id = $1`,
    [batchId],
  )
  const ids = all.rows.filter((r) => r.deletable).map((r) => r.id)
  let deleted = 0
  for (const id of ids) {
    const media = await db.query<{ media_id: number }>(
      `UPDATE import_photos SET state = CASE WHEN state IN ('queued', 'processing') THEN 'error'::enum_import_photos_state ELSE state END,
         error = CASE WHEN state IN ('queued', 'processing') THEN 'Чернетку видалено.' ELSE error END,
         updated_at = now()
       WHERE product_id = $1 RETURNING media_id`,
      [id],
    )
    const rows = await db.query<{ id: number }>(
      'SELECT id FROM import_rows WHERE product_id = $1 AND batch_id = $2',
      [id, batchId],
    )
    // Re-check under the delete: still a never-published draft of this batch.
    const res = await payload.delete({
      collection: 'products',
      where: {
        and: [
          { id: { equals: id } },
          { importBatch: { equals: batchId } },
          { lifecycle: { equals: 'draft' } },
          { firstPublishedAt: { exists: false } },
          { keycrmOfferId: { exists: false } },
        ],
      },
      overrideAccess: true,
      depth: 0,
    })
    if (!res.docs.length) continue
    deleted++
    await db.query(
      `UPDATE import_rows SET outcome_text = 'Чернетку видалено.', updated_at = now()
       WHERE id = ANY($1::int[])`,
      [rows.rows.map((r) => r.id)],
    )
    for (const m of media.rows) {
      if (m.media_id == null) continue
      // Only media this import made and nothing else uses.
      const used = await db.query(`SELECT 1 FROM products_rels WHERE media_id = $1 LIMIT 1`, [
        m.media_id,
      ])
      if (used.rows.length) continue
      await payload
        .delete({ collection: 'media', id: m.media_id, overrideAccess: true })
        .catch(() => undefined)
    }
  }
  const donors = await deleteBatchDonors(payload, batchId)
  return { deleted, kept: all.rows.length - deleted, donors }
}

/**
 * Donors this batch made (`import_rows.data.createdDonorId`) that no product
 * uses any more — removed with the drafts (owner 14.12): donors are public
 * (`GET /api/donors`, the «Ще з цього авто» card). A donor another product
 * points to stays; donors found by «№ авто» were not made here and are never
 * removed.
 */
async function deleteBatchDonors(payload: Payload, batchId: number): Promise<number> {
  const db = pool(payload)
  const r = await db.query<{ id: number }>(
    `SELECT DISTINCT (r.data->>'createdDonorId')::int AS id FROM import_rows r
     WHERE r.batch_id = $1 AND r.data ? 'createdDonorId'
       AND NOT EXISTS (SELECT 1 FROM products p WHERE p.donor_id = (r.data->>'createdDonorId')::int)`,
    [batchId],
  )
  let n = 0
  for (const { id } of r.rows) {
    const used = await db.query('SELECT 1 FROM products WHERE donor_id = $1 LIMIT 1', [id])
    if (used.rows.length) continue
    const res = await payload.delete({
      collection: 'donors',
      where: { id: { equals: id } },
      overrideAccess: true,
      depth: 0,
    })
    n += res.docs.length
  }
  return n
}
