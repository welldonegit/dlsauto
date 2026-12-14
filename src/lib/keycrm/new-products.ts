/**
 * New products of the site and KeyCRM — the one link logic (batch 26, ARCH
 * §2.4, §11.3, §12, §13). Used by the Р84 worker pass, the «Прив'язати
 * знайдені» button and the fresh reconcile before the file «Не пов'язані з
 * KeyCRM» (all in the worker: one KeyCRM limiter, ARCH §14):
 *  1. {@link loadNewCandidates} — which products a caller looks at;
 *  2. {@link readAndClassify} — a COMPLETE read of KeyCRM by their skus
 *     (`readOffersBySku`): link / «розбіжність» / missing / «не перевірено»;
 *  3. {@link linkVerdicts} — link the unambiguous ones (ids only, never by a
 *     KeyCRM write), read their available stock at once and run it through the
 *     stock rule (opens the product or gives «немає залишку в KeyCRM»). A card
 *     our file created (path Б) gets the initial stock written once
 *     (`initialStockDecision`); a stock request whose answer was lost is
 *     resolved by reading, never by writing again.
 * KeyCRM is never asked to delete anything.
 */
import type { Pool } from 'pg'

import { log } from '@/integrations/http'
import {
  applyStockRows,
  chunk,
  classifyOffers,
  getStocks,
  initialStockDecision,
  type KeycrmClient,
  type OfferStock,
  type OfferVerdict,
  readOffersBySku,
  setStocks,
  type StockRow,
} from '@/integrations/keycrm'
import { BLOCKING_ISSUES } from '@/lib/rules/keycrm-issue'

import { pgStockStore } from './db'

const SCOPE = 'keycrm'

export type NewCandidate = {
  id: number
  sku: string
  quantity: number
  inReserve: number
  lifecycle: string
  needsReview: boolean
  keycrmOfferId: number | null
  keycrmIssue: string | null
}

/**
 * Who looks at which products:
 *  - `r84`: the worker pass — published new products without a link and
 *    without a reason that waits for «Повторити», plus linked ones whose
 *    stock was not read yet or whose path-Б initial stock is pending; the worker adds old site-made
 *    products (`orWhere`, its own status clause — ARCH В9: none today);
 *  - `link`: «Прив'язати знайдені» — the same, new products only;
 *  - `file`: the file «Не пов'язані з KeyCRM» — published new products without
 *    a link, not in review (В14), no blocking reason;
 *  - `check`: «Звірити з KeyCRM» — every published new product.
 * Drafts — never.
 */
export type CandidateScope = 'r84' | 'link' | 'file' | 'check'

const BLOCKING_SQL = `(${BLOCKING_ISSUES.map((i) => `'${i}'`).join(', ')})`

/** A linked new product whose initial stock (path Б) is not settled yet. */
export const PENDING_FILE_STOCK_SQL = `(
  (EXISTS (SELECT 1 FROM keycrm_file_exports e, jsonb_array_elements(e.items) it
            WHERE (it->>'id')::int = p.id)
     AND NOT EXISTS (SELECT 1 FROM keycrm_transfers t WHERE t.product_id = p.id))
  OR EXISTS (SELECT 1 FROM keycrm_transfers t WHERE t.product_id = p.id
              AND t.path = 'file' AND t.stage IN ('stock_requested', 'stock_written')))`

const AWAITING_FREE = `p.lifecycle = 'awaiting_keycrm' AND p.keycrm_offer_id IS NULL
  AND (p.keycrm_issue IS NULL OR p.keycrm_issue NOT IN ${BLOCKING_SQL})`

/**
 * Linked new products still to settle: the stock was never read after the
 * link (no reason yet — the read failed), or the path-Б initial stock is
 * pending. Read again on the next pass instead of waiting for the 30-min
 * reconcile.
 */
const LINKED_PENDING = `p.lifecycle = 'awaiting_keycrm' AND p.keycrm_offer_id IS NOT NULL
  AND (p.keycrm_issue IS NULL
       OR (p.keycrm_issue = 'no_stock' AND ${PENDING_FILE_STOCK_SQL}))`

function scopeSql(scope: CandidateScope): string {
  switch (scope) {
    case 'r84':
      // + the caller's clause for old site-made products (worker/keycrm.ts).
      return `(p.prom_id IS NULL OR p.prom_id = '') AND ((${AWAITING_FREE}) OR (${LINKED_PENDING}))`
    case 'link':
      return `((${AWAITING_FREE}) OR (${LINKED_PENDING}))`
    case 'file':
      return `${AWAITING_FREE} AND COALESCE(p.needs_review, false) = false`
    case 'check':
      return `p.lifecycle IN ('awaiting_keycrm', 'open')`
  }
}

export async function loadNewCandidates(
  pool: Pool,
  scope: CandidateScope,
  opts: { batchId?: number | null; limit?: number; orWhere?: string } = {},
): Promise<NewCandidate[]> {
  const params: unknown[] = []
  let where = scopeSql(scope)
  if (opts.orWhere) where = `((${where}) OR (${opts.orWhere}))`
  if (opts.batchId != null) {
    params.push(opts.batchId)
    where += ` AND p.import_batch_id = $${params.length}`
  }
  params.push(opts.limit ?? 500)
  const { rows } = await pool.query<{
    id: number
    sku: string
    quantity: string | null
    in_reserve: string | null
    lifecycle: string
    needs_review: boolean | null
    keycrm_offer_id: string | null
    keycrm_issue: string | null
  }>(
    `SELECT p.id, p.sku, p.quantity, p.in_reserve, p.lifecycle::text AS lifecycle, p.needs_review,
            p.keycrm_offer_id, p.keycrm_issue::text AS keycrm_issue
       FROM products p WHERE ${where} ORDER BY p.id LIMIT $${params.length}`,
    params,
  )
  return rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    quantity: Number(r.quantity ?? 0),
    inReserve: Number(r.in_reserve ?? 0),
    lifecycle: r.lifecycle,
    needsReview: r.needs_review === true,
    keycrmOfferId: r.keycrm_offer_id == null ? null : Number(r.keycrm_offer_id),
    keycrmIssue: r.keycrm_issue,
  }))
}

export type Classified = {
  verdicts: OfferVerdict[]
  /** Skus whose KeyCRM read was incomplete — «не перевірено». */
  unverified: string[]
}

/** Complete read by sku + the verdict per product (offers linked to other products of ours count). */
export async function readAndClassify(
  client: KeycrmClient,
  pool: Pool,
  rows: Pick<NewCandidate, 'sku'>[],
): Promise<Classified> {
  if (!rows.length) return { verdicts: [], unverified: [] }
  const read = await readOffersBySku(
    client,
    rows.map((r) => r.sku),
  )
  const unverified = new Set(read.unverified)
  const offerIds = [...new Set(read.offers.map((o) => o.id))]
  const taken = offerIds.length
    ? await pool.query<{ keycrm_offer_id: string; sku: string }>(
        `SELECT keycrm_offer_id, sku FROM products WHERE keycrm_offer_id = ANY($1::int[])`,
        [offerIds],
      )
    : { rows: [] }
  const linkedElsewhere = new Map(taken.rows.map((t) => [Number(t.keycrm_offer_id), t.sku]))
  const verdicts = classifyOffers(
    rows.map((r) => r.sku).filter((s) => !unverified.has(s)),
    read.offers,
    linkedElsewhere,
  )
  return { verdicts, unverified: [...unverified] }
}

export type LinkStats = {
  /** Linked by this call (ids written now). */
  linked: string[]
  /** Opened by the stock rule (positive available stock). */
  opened: string[]
  /** «Розбіжність» (written to the list only with `markMismatch`). */
  mismatches: { sku: string; text: string }[]
  /** Path Б: initial stock written to KeyCRM and confirmed. */
  stockWritten: string[]
  /** Path Б: stock answer lost and KeyCRM shows another number — «ручна перевірка». */
  manualCheck: string[]
  /** For the cache: products whose numbers or life cycle changed. */
  touched: { slug?: string | null }[]
}

type FileInfo = {
  product_id: number
  read_at: Date | null
  export_id: number | null
  quantity: string | null
  t_stage: string | null
  t_sent: string | null
}

async function loadFileInfo(pool: Pool, ids: number[]): Promise<Map<number, FileInfo>> {
  if (!ids.length) return new Map()
  const { rows } = await pool.query<FileInfo>(
    `SELECT p.id AS product_id,
            (SELECT min(e.read_at) FROM keycrm_file_exports e, jsonb_array_elements(e.items) it
              WHERE (it->>'id')::int = p.id) AS read_at,
            (SELECT e.id FROM keycrm_file_exports e, jsonb_array_elements(e.items) it
              WHERE (it->>'id')::int = p.id ORDER BY e.read_at DESC LIMIT 1) AS export_id,
            (SELECT it->>'quantity' FROM keycrm_file_exports e, jsonb_array_elements(e.items) it
              WHERE (it->>'id')::int = p.id ORDER BY e.read_at DESC LIMIT 1) AS quantity,
            t.stage::text AS t_stage, t.sent_quantity AS t_sent
       FROM products p LEFT JOIN keycrm_transfers t ON t.product_id = p.id
      WHERE p.id = ANY($1::int[])`,
    [ids],
  )
  return new Map(rows.map((r) => [r.product_id, r]))
}

async function setTransfer(
  pool: Pool,
  productId: number,
  stage: 'stock_written' | 'done',
  extra: { error?: string } = {},
) {
  await pool.query(
    `UPDATE keycrm_transfers SET stage = $2, stage_at = now(), updated_at = now(),
            last_error = COALESCE($3, last_error)
      WHERE product_id = $1`,
    [productId, stage, extra.error ?? null],
  )
}

async function markIssue(
  pool: Pool,
  productId: number,
  issue: 'mismatch' | 'manual_stock_check',
  text: string,
): Promise<number> {
  const res = await pool.query(
    `UPDATE products SET keycrm_issue = $2, keycrm_issue_text = $3, keycrm_issue_at = now(),
            updated_at = now()
      WHERE id = $1 AND lifecycle = 'awaiting_keycrm'`,
    [productId, issue, text.slice(0, 300)],
  )
  return res.rowCount ?? 0
}

const stockRowOf = (s: OfferStock): StockRow => ({
  offer_id: s.id,
  sku: s.sku,
  in_stock: s.quantity,
  in_reserve: s.reserve,
})

async function readStocks(
  client: KeycrmClient,
  skus: string[],
): Promise<Map<string, OfferStock> | null> {
  const out = new Map<string, OfferStock>()
  try {
    for (const part of chunk(skus, 50)) {
      const res = await getStocks(client, { skus: part })
      for (const s of res?.data ?? []) if (s.sku) out.set(s.sku.trim(), s)
    }
    return out
  } catch (err) {
    log(SCOPE, 'warn', `new products: stock read failed: ${String(err)}`)
    return null
  }
}

/**
 * Link the unambiguous verdicts, read their stock, open by the stock rule;
 * path Б initial stock once. `markMismatch` — write «розбіжність» to the list
 * (the worker pass and the file reconcile; the button only shows it).
 */
export async function linkVerdicts(
  deps: { client: KeycrmClient; pool: Pool; warehouseId: number | null },
  rows: NewCandidate[],
  verdicts: OfferVerdict[],
  opts: { markMismatch: boolean },
): Promise<LinkStats> {
  const { client, pool } = deps
  const out: LinkStats = {
    linked: [],
    opened: [],
    mismatches: [],
    stockWritten: [],
    manualCheck: [],
    touched: [],
  }
  const bySku = new Map(rows.map((r) => [r.sku, r]))
  const go: { row: NewCandidate; v: Extract<OfferVerdict, { kind: 'link' }> }[] = []

  for (const v of verdicts) {
    const r = bySku.get(v.sku)
    if (!r) continue
    if (v.kind === 'mismatch') {
      out.mismatches.push({ sku: v.sku, text: v.text })
      if (!opts.markMismatch || r.keycrmOfferId != null) continue
      if (r.lifecycle !== 'awaiting_keycrm') {
        log(SCOPE, 'warn', `new products: ${r.sku} — ${v.text}`)
        continue
      }
      await pool.query(
        `UPDATE products SET keycrm_issue = 'mismatch', keycrm_issue_text = $2,
                keycrm_issue_at = now(), updated_at = now()
          WHERE id = $1 AND lifecycle = 'awaiting_keycrm' AND keycrm_offer_id IS NULL`,
        [r.id, v.text.slice(0, 300)],
      )
      continue
    }
    if (v.kind !== 'link') continue
    if (r.keycrmOfferId != null) {
      // Already ours (path Б stock pending): only when it is this very card.
      if (r.keycrmOfferId === v.offerId) go.push({ row: r, v })
      continue
    }
    const res = await pool.query(
      `UPDATE products SET keycrm_offer_id = $2, keycrm_product_id = $3, updated_at = now()
        WHERE id = $1 AND keycrm_offer_id IS NULL`,
      [r.id, v.offerId, v.productId],
    )
    if (res.rowCount) {
      out.linked.push(r.sku)
      go.push({ row: r, v })
    }
  }
  if (!go.length) return out

  // Read the available stock of every linked product at once.
  const stocks = await readStocks(
    client,
    go.map((g) => g.row.sku),
  )
  if (!stocks) return out // linked anyway; the 30-min reconcile reads linked awaiting products
  const files = await loadFileInfo(
    pool,
    go.map((g) => g.row.id),
  )
  const store = pgStockStore(pool)
  const apply = async (rowsToApply: StockRow[]) => {
    if (!rowsToApply.length) return
    const r = await applyStockRows(store, rowsToApply)
    out.opened.push(...r.opened.map((o) => o.sku))
    out.touched.push(...r.opened, ...r.changed)
  }

  const plain: StockRow[] = []
  const toWrite: { row: NewCandidate; v: (typeof go)[number]['v']; sent: number }[] = []
  for (const { row, v } of go) {
    const s = stocks.get(row.sku)
    const f = files.get(row.id)
    const stage = f?.t_stage ?? null
    if (stage === 'stock_requested' || stage === 'stock_written') {
      // A stock request of ours whose answer we did not see: read, never rewrite.
      const sent = Number(f?.t_sent ?? NaN)
      if (s && (s.quantity === sent || stage === 'stock_written')) {
        await setTransfer(pool, row.id, 'done')
      } else if (s) {
        const n = await markIssue(
          pool,
          row.id,
          'manual_stock_check',
          `Залишок у KeyCRM ${s.quantity}, сайт надсилав ${Number.isFinite(sent) ? sent : '?'} — перевірте вручну.`,
        )
        if (n) out.manualCheck.push(row.sku)
      }
      if (s) plain.push(stockRowOf(s))
      continue
    }
    const decision = initialStockDecision({
      lifecycle: row.lifecycle,
      exportReadAt: f?.read_at ? new Date(f.read_at) : null,
      transfer: stage != null,
      cardCreatedAt: v.createdAt,
      stock: s ? { quantity: s.quantity, reserve: s.reserve } : v.stock,
    })
    const sent = Math.max(0, Math.floor(Number(f?.quantity ?? NaN)))
    if (decision === 'write' && deps.warehouseId && Number.isFinite(sent) && sent > 0) {
      // Claim the one write: the stage goes in BEFORE the request.
      const claim = await pool.query(
        `INSERT INTO keycrm_transfers (product_id, path, stage, stage_at, keycrm_product_id,
                keycrm_offer_id, sent_quantity, attempts, first_queued_at, file_export_id)
         VALUES ($1, 'file', 'stock_requested', now(), $2, $3, $4, 1, now(), $5)
         ON CONFLICT (product_id) DO NOTHING RETURNING id`,
        [row.id, v.productId, v.offerId, sent, f?.export_id ?? null],
      )
      if (claim.rowCount) {
        toWrite.push({ row, v, sent })
        continue
      }
    } else if (decision === 'write' && !deps.warehouseId) {
      log(
        SCOPE,
        'warn',
        `new products: ${row.sku} — KEYCRM_WAREHOUSE_ID not set, stock not written`,
      )
    }
    if (s) plain.push(stockRowOf(s))
  }
  await apply(plain)

  if (toWrite.length && deps.warehouseId) {
    let putError: string | null = null
    try {
      await setStocks(
        client,
        deps.warehouseId,
        toWrite.map((w) => ({ sku: w.row.sku, quantity: w.sent })),
      )
      for (const w of toWrite) await setTransfer(pool, w.row.id, 'stock_written')
    } catch (err) {
      putError = String(err).slice(0, 300)
      log(SCOPE, 'warn', `new products: initial stock write failed, reading back: ${putError}`)
    }
    const back = await readStocks(
      client,
      toWrite.map((w) => w.row.sku),
    )
    if (back) {
      const rowsBack: StockRow[] = []
      for (const w of toWrite) {
        const s = back.get(w.row.sku)
        if (s && (s.quantity === w.sent || putError == null)) {
          await setTransfer(pool, w.row.id, 'done')
          if (s.quantity === w.sent) out.stockWritten.push(w.row.sku)
        } else {
          const n = await markIssue(
            pool,
            w.row.id,
            'manual_stock_check',
            `Залишок у KeyCRM ${s ? s.quantity : 'не прочитано'}, сайт надсилав ${w.sent} — перевірте вручну.`,
          )
          if (putError)
            await pool.query(`UPDATE keycrm_transfers SET last_error = $2 WHERE product_id = $1`, [
              w.row.id,
              putError,
            ])
          if (n) out.manualCheck.push(w.row.sku)
        }
        if (s) rowsBack.push(stockRowOf(s))
      }
      await apply(rowsBack)
    }
    // Read failed: the stage stays `stock_requested`/`stock_written`; the next
    // pass resolves it by reading (the product is a candidate while pending).
  }
  return out
}
