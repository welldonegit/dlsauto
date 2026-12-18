import type { Payload, RequiredDataFromCollectionSlug } from 'payload'

import { isPriceFromKeycrm } from '@/lib/prices/config'
import type { Product } from '@/payload-types'
import { SKIP_RECEIVED_AT } from '@/lib/rules/isNew'
import { hidesUntilReview } from '@/lib/rules/review'

import type { PhotoFile } from './analyze'
import {
  CONDITION_VALUE,
  ORIGINAL_VALUE,
  type DiffLine,
  type NewProductData,
  type SpecValue,
  type UpdateData,
} from './parse'
import { pool } from './service'

/**
 * Creating drafts and applying updates of a confirmed batch (batch 26, session
 * 26.2b, ARCH §4.2, §4.5, §4.6). Runs in the worker: the batch is `creating`,
 * every confirmed row without an outcome is handled one by one, so a restart of
 * web or worker goes on from the same row.
 *
 * - New row → product `lifecycle = draft` (never sent to KeyCRM, not published),
 *   `importKey = <batch>:<rowKey>` (unique — a repeat finds the product made
 *   before instead of a second one); the article by the model (the Products
 *   hook, Р65) — a clash on the unique `sku` (a parallel admin create) is
 *   retried up to 3 times; then the row's photos are queued.
 * - Update row → only the fields of its «поточне → нове», as a manual edit of
 *   the card; the card changed since the preview — skipped («картку змінено»).
 */

type Say = (level: 'info' | 'warn' | 'error', msg: string) => void

const SKU_ATTEMPTS = 3

type BatchRow = { id: number; new_arrivals: boolean | null }

type DbRow = {
  id: number
  kind: 'new' | 'update' | 'skip'
  row_key: string
  data: unknown
  photo_files: PhotoFile[] | null
  product_id: number | null
  diff: DiffLine[] | null
  diff_base_updated_at: Date | null
}

/** Rows a batch would still act on: new without an outcome (or failed), updates not applied. */
export const ACTIONABLE_ROW_SQL = `
  coalesce(jsonb_array_length(r.errors), 0) = 0 AND (
    (r.kind = 'new' AND (r.outcome IS NULL OR r.outcome = 'error')
      AND (r.data->>'partTypeId') IS NOT NULL)
    OR (r.kind = 'update' AND r.outcome IS NULL))`

// ------------------------------------------------------------------ helpers

function errorText(e: unknown): string {
  const data = (e as { data?: { errors?: { path?: string; message?: string }[] } }).data
  const parts = data?.errors?.map((x) => [x.path, x.message].filter(Boolean).join(': '))
  const text = parts?.length ? parts.join('; ') : e instanceof Error ? e.message : String(e)
  return text.slice(0, 300)
}

function isSkuClash(e: unknown): boolean {
  const data = (e as { data?: { errors?: { path?: string }[] } }).data
  if (data?.errors?.some((x) => x.path === 'sku')) return true
  const msg = e instanceof Error ? e.message : String(e)
  return /products_sku_idx|\bsku\b.*unique|unique.*\bsku\b/i.test(msg)
}

async function productByImportKey(payload: Payload, key: string): Promise<number | null> {
  const r = await pool(payload).query<{ id: number }>(
    'SELECT id FROM products WHERE import_key = $1',
    [key],
  )
  return r.rows[0]?.id ?? null
}

/** Donor by «№ авто» (unique across the yard, Р41); made with the part's model if new. */
async function findOrMakeDonor(
  payload: Payload,
  d: { label: string; year: number | null } | null | undefined,
  modelId: number | null,
): Promise<{ id: number; created: boolean } | null> {
  if (!d?.label) return null
  const find = async () =>
    (
      await payload.find({
        collection: 'donors',
        where: { label: { equals: d.label } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0]?.id ?? null
  const found = await find()
  if (found != null) return { id: found, created: false }
  if (modelId == null) return null
  try {
    const created = await payload.create({
      collection: 'donors',
      data: { label: d.label, model: modelId, year: d.year ?? undefined },
      overrideAccess: true,
    })
    return { id: created.id, created: true }
  } catch (e) {
    const again = await find()
    if (again != null) return { id: again, created: false }
    throw e
  }
}

// ------------------------------------------------------------------- create

export function newProductData(
  d: NewProductData,
  batchId: number,
  importKey: string,
  donor: number | null,
): RequiredDataFromCollectionSlug<'products'> {
  const review = d.reviewReasons as NonNullable<Product['reviewReasons']>
  return {
    // Empty — the Products hook sets the article by the model (Р65).
    sku: '',
    name: d.name,
    partType: d.partTypeId as number,
    category: d.categoryId as number,
    position: (d.position ?? undefined) as Product['position'],
    model: d.modelId ?? undefined,
    alsoFits: d.alsoFits.map((m) => m.id),
    donor: donor ?? undefined,
    conditionLabel:
      CONDITION_VALUE[(d.conditionLabel ?? '') as keyof typeof CONDITION_VALUE] ?? 'used',
    conditionText: d.conditionText,
    isOriginal: ORIGINAL_VALUE[d.isOriginal] ?? 'original',
    price: d.price as number,
    warrantyDays: d.warrantyDays ?? 14,
    quantity: d.quantity,
    inReserve: 0,
    // «На перевірці» stays hidden until a human checks it (hidesUntilReview).
    status: (hidesUntilReview(review) ? 'hidden' : 'in_stock') as Product['status'],
    needsReview: review.length > 0,
    reviewReasons: review,
    pickupPoint: d.pickupPointId ?? undefined,
    oem: d.oem.map((number) => ({ number })),
    crossNumbers: d.cross.map((number) => ({ number })),
    specValues: d.specValues.map((s) => ({ key: s.key, label: s.label, value: s.value })),
    specs: d.specs.map((s) => ({ label: s.label, value: s.value })),
    importBatch: batchId,
    importKey,
    lifecycle: 'draft' as const,
  }
}

const PHOTO_KINDS = new Set(['jpeg', 'png', 'webp', 'heic'])

async function finishCreated(
  payload: Payload,
  batchId: number,
  row: DbRow,
  productId: number,
  note: string | null,
): Promise<void> {
  const client = await pool(payload).connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT 1 FROM import_rows WHERE id = $1 FOR UPDATE', [row.id])
    const has = await client.query('SELECT 1 FROM import_photos WHERE row_id = $1 LIMIT 1', [
      row.id,
    ])
    if (!has.rows.length) {
      for (const f of row.photo_files ?? []) {
        if (!PHOTO_KINDS.has(f.kind)) continue
        const heic = f.kind === 'heic'
        await client.query(
          `INSERT INTO import_photos (batch_id, row_id, product_id, upload_id, entry_name, role, "order", state, attempts, error)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9)`,
          [
            batchId,
            row.id,
            productId,
            f.upload,
            f.path,
            f.role,
            f.order,
            heic ? 'error' : 'queued',
            heic ? 'Фото у форматі HEIC — експортуйте в JPEG.' : null,
          ],
        )
      }
    }
    // The article given to this row is kept on it for good (owner 14.12): it
    // went to the client in the result table, so it is never given again.
    await client.query(
      `UPDATE import_rows SET outcome = 'created', outcome_text = $2, product_id = $3,
         data = jsonb_set(coalesce(data, '{}'::jsonb), '{issuedSku}',
           to_jsonb((SELECT sku FROM products WHERE id = $3)::text)),
         updated_at = now()
       WHERE id = $1`,
      [row.id, note, productId],
    )
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
}

async function createRow(payload: Payload, batch: BatchRow, row: DbRow): Promise<void> {
  const d = row.data as NewProductData
  const key = `${batch.id}:${row.row_key}`
  let productId = await productByImportKey(payload, key)
  let note: string | null = null
  if (productId == null) {
    const made = await findOrMakeDonor(payload, d.donor, d.modelId)
    // A donor this row made — removed with the batch's drafts if nothing else uses it.
    if (made?.created)
      await pool(payload).query(
        `UPDATE import_rows SET data = jsonb_set(data, '{createdDonorId}', to_jsonb($2::int)) WHERE id = $1`,
        [row.id, made.id],
      )
    const donor = made?.id ?? null
    if (d.donor && donor == null) note = `Донора «${d.donor.label}» не створено: немає моделі.`
    const context = batch.new_arrivals === false ? { [SKIP_RECEIVED_AT]: true } : {}
    for (let attempt = 1; productId == null; attempt++) {
      try {
        const created = await payload.create({
          collection: 'products',
          data: newProductData(d, batch.id, key, donor),
          locale: 'uk',
          depth: 0,
          overrideAccess: true,
          context,
        })
        productId = created.id
      } catch (e) {
        // Made by an earlier attempt that lost its answer — the unique key finds it.
        productId = await productByImportKey(payload, key)
        if (productId != null) break
        if (isSkuClash(e) && attempt < SKU_ATTEMPTS) continue
        throw e
      }
    }
  }
  await finishCreated(payload, batch.id, row, productId, note)
}

// ------------------------------------------------------------------- update

type CurrentDoc = Product

/** The changes of an update row as a Products patch: only the fields of its diff. */
export async function updatePatch(
  payload: Payload,
  cur: CurrentDoc,
  data: UpdateData,
  fields: Set<string>,
): Promise<Record<string, unknown>> {
  const patch: Record<string, unknown> = {}
  const relId = (v: unknown) =>
    v == null ? null : typeof v === 'object' ? (v as { id: number }).id : (v as number)
  if (fields.has('name') && data.name != null) patch.name = data.name
  if (fields.has('modelId') && data.modelId != null) patch.model = data.modelId
  if (fields.has('price') && data.price != null) patch.price = data.price
  if (fields.has('conditionLabel') && data.conditionLabel)
    patch.conditionLabel = CONDITION_VALUE[data.conditionLabel as keyof typeof CONDITION_VALUE]
  if (fields.has('conditionText') && data.conditionText != null)
    patch.conditionText = data.conditionText
  if (fields.has('warrantyDays') && data.warrantyDays != null)
    patch.warrantyDays = data.warrantyDays
  if (fields.has('oem') && data.oem) patch.oem = data.oem.map((number) => ({ number }))
  if (fields.has('cross') && data.cross)
    patch.crossNumbers = data.cross.map((number) => ({ number }))
  if (fields.has('alsoFits') && data.alsoFits) patch.alsoFits = data.alsoFits
  if (fields.has('pickupPointId') && data.pickupPointId != null)
    patch.pickupPoint = data.pickupPointId
  if (fields.has('isOriginal') && data.isOriginal)
    patch.isOriginal = ORIGINAL_VALUE[data.isOriginal]
  if (fields.has('donor') && data.donor) {
    const donor = await findOrMakeDonor(payload, data.donor, data.modelId ?? relId(cur.model))
    if (donor) patch.donor = donor.id
  }
  const specs = (data.specValues ?? []).filter((s: SpecValue) => fields.has(`spec:${s.key}`))
  if (specs.length) {
    // Rows keep their ids, so the ru texts of the other rows stay (Payload).
    const rows = (cur.specValues ?? []).map((s) => ({
      id: s.id,
      key: s.key,
      label: s.label,
      value: s.value,
    }))
    for (const s of specs) {
      const at = rows.find((r) => r.key === s.key)
      if (at) at.value = s.value
      else rows.push({ id: undefined, key: s.key, label: s.label, value: s.value })
    }
    patch.specValues = rows
  }
  return patch
}

async function updateRow(payload: Payload, row: DbRow): Promise<void> {
  const db = pool(payload)
  const set = (outcome: string, text: string | null) =>
    db.query(
      `UPDATE import_rows SET outcome = $2, outcome_text = $3, updated_at = now() WHERE id = $1`,
      [row.id, outcome, text],
    )
  const diff = row.diff ?? []
  if (!diff.length) return void (await set('unchanged', null))
  if (row.product_id == null) return void (await set('error', 'Товар не знайдено.'))
  const cur = await payload
    .findByID({
      collection: 'products',
      id: row.product_id,
      depth: 0,
      locale: 'uk',
      overrideAccess: true,
    })
    .catch(() => null)
  if (!cur) return void (await set('error', 'Товар не знайдено.'))
  const base = row.diff_base_updated_at ? new Date(row.diff_base_updated_at).getTime() : NaN
  if (new Date(cur.updatedAt).getTime() !== base)
    return void (await set('changed', 'Картку змінено, перевірте ще раз.'))
  const patch = await updatePatch(
    payload,
    cur,
    row.data as UpdateData,
    new Set(diff.map((x) => x.field)),
  )
  // Р92: with prices from KeyCRM a linked product's price is KeyCRM's — the
  // table does not change it; the result table says so.
  let note: string | null = null
  if ('price' in patch && keepsKeycrmPrice(cur)) {
    delete patch.price
    note = KEYCRM_PRICE_NOTE
  }
  if (!Object.keys(patch).length) return void (await set('unchanged', note))
  await payload.update({
    collection: 'products',
    id: row.product_id,
    data: patch,
    locale: 'uk',
    depth: 0,
    overrideAccess: true,
  })
  await set('updated', note)
}

/** Result-table note of a row whose price was left to KeyCRM (Р92). */
export const KEYCRM_PRICE_NOTE = 'Ціну не змінено: її веде KeyCRM (змініть «Вартість» у KeyCRM).'

/** A linked product while prices come from KeyCRM — its price is not the table's. */
export function keepsKeycrmPrice(cur: Pick<Product, 'keycrmOfferId'>, env = process.env): boolean {
  return isPriceFromKeycrm(env) && cur.keycrmOfferId != null
}

// -------------------------------------------------------------------- batch

/**
 * All confirmed rows are handled: rows still to act on (the other kind, similar
 * rows not confirmed, failed rows to repeat) → `review`, the lock is kept and
 * the page offers them; none → `done`, the lock is released (photos go on).
 */
async function finalize(payload: Payload, batchId: number, say: Say): Promise<void> {
  const db = pool(payload)
  const left = await db.query<{ n: string }>(
    `SELECT count(*) AS n FROM import_rows r WHERE r.batch_id = $1 AND ${ACTIONABLE_ROW_SQL}`,
    [batchId],
  )
  const more = Number(left.rows[0]?.n ?? 0) > 0
  await db.query(
    `UPDATE import_batches SET status = $2, active = $3, last_activity_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'creating'`,
    [batchId, more ? 'review' : 'done', more],
  )
  say('info', `batch ${batchId}: rows done → ${more ? 'review' : 'done'}`)
}

/**
 * Work the `creating` batch for up to `budgetMs`. Returns true when there was
 * a batch to work.
 */
export async function processCreatingBatch(
  payload: Payload,
  say: Say,
  budgetMs = 20_000,
): Promise<boolean> {
  const db = pool(payload)
  const started = Date.now()
  const b = await db.query<BatchRow>(
    `SELECT id, new_arrivals FROM import_batches WHERE active AND status = 'creating' LIMIT 1`,
  )
  const batch = b.rows[0]
  if (!batch) return false
  // At least one row per call, then while the budget lasts.
  for (let first = true; first || Date.now() - started < budgetMs; first = false) {
    // Cancelled meanwhile — stop at once.
    const live = await db.query<{ status: string; active: boolean }>(
      'SELECT status, active FROM import_batches WHERE id = $1',
      [batch.id],
    )
    if (!live.rows[0]?.active || live.rows[0].status !== 'creating') return true
    const r = await db.query<DbRow>(
      `SELECT id, kind, row_key, data, photo_files, product_id, diff, diff_base_updated_at
       FROM import_rows WHERE batch_id = $1 AND confirmed AND outcome IS NULL
       ORDER BY id LIMIT 1`,
      [batch.id],
    )
    const row = r.rows[0]
    if (!row) {
      await finalize(payload, batch.id, say)
      return true
    }
    try {
      if (row.kind === 'new') await createRow(payload, batch, row)
      else if (row.kind === 'update') await updateRow(payload, row)
      else await db.query(`UPDATE import_rows SET confirmed = false WHERE id = $1`, [row.id])
    } catch (e) {
      say('error', `batch ${batch.id}: row ${row.id} failed: ${String(e)}`)
      await db.query(
        `UPDATE import_rows SET outcome = 'error', outcome_text = $2, updated_at = now() WHERE id = $1`,
        [row.id, `Не вдалося: ${errorText(e)}`],
      )
    }
    await db.query('UPDATE import_batches SET last_activity_at = now() WHERE id = $1', [batch.id])
  }
  return true
}
