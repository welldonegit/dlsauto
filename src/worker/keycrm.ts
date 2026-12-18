/**
 * KeyCRM worker jobs (stage 6 §6). All behind `KEYCRM_ENABLED` (off → every job
 * returns at once, nothing is sent). All calls share the process-wide limiter
 * (≥ 3 s apart, Р22), so jobs simply queue behind each other.
 *  - order sync (every minute): due pending/failed orders whose products are all
 *    linked (keycrmOfferId) → POST /order; the rest wait untouched (orders.ts);
 *  - stock reconcile (every 30 min: products in stock or reserved; nightly: all
 *    offers, page by page) through the same stock rule as the webhook (Р23);
 *    the 30-min one also re-links by sku a product whose KeyCRM card was
 *    replaced (owner 14.12, lib/keycrm/relink.ts);
 *  - new products (every 10 min, batch 26 rules — see runKeycrmNewProducts): a
 *    published new product without keycrmOfferId and without promId → link if
 *    KeyCRM has exactly that sku (and read its stock: the stock rule opens it),
 *    a «розбіжність» goes to the list; never created here (owner 14.12: a new
 *    product reaches KeyCRM by the file «Не пов'язані з KeyCRM», path Б).
 *  - prices (Р92): the reconcile rows carry «Вартість» — handed to the price
 *    round (keycrm-prices.ts; the round itself reads `/offers` page by page).
 * Cache: the worker cannot drop Next's cache itself → `revalidateFromWorker`.
 */
import type { Pool } from 'pg'

import { log } from '@/integrations/http'
import {
  applyStockRows,
  chunk,
  createKeycrmClient,
  getStocks,
  type KeycrmClient,
  keycrmConfig,
  type KeycrmConfig,
  type StockRow,
  syncOrder,
} from '@/integrations/keycrm'
import { getSiteUrl } from '@/lib/env'
import { payloadOrderStore, pgPool, pgStockStore, stockTags } from '@/lib/keycrm/db'
import { linkVerdicts, loadNewCandidates, readAndClassify } from '@/lib/keycrm/new-products'
import { loadDueOrders } from '@/lib/keycrm/orders'
import { reconcileChunk } from '@/lib/keycrm/relink'
import { revalidateFromWorker } from '@/lib/keycrm/revalidate'
import { getPayloadClient } from '@/lib/payload'

import { addReconcilePrices } from './keycrm-prices'

const SCOPE = 'keycrm'

let client: KeycrmClient | null = null
/** The worker's KeyCRM client (one limiter for every job). */
export function kc(cfg: KeycrmConfig): KeycrmClient {
  client ??= createKeycrmClient({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey })
  return client
}

// ---------------------------------------------------------------- orders

export async function runKeycrmOrderSync(
  now = Date.now(),
): Promise<{ sent: number; failed: number }> {
  const cfg = keycrmConfig()
  if (!cfg.enabled) return { sent: 0, failed: 0 }
  if (!cfg.sourceId) {
    log(SCOPE, 'warn', 'order sync skipped: KEYCRM_SOURCE_ID is not set')
    return { sent: 0, failed: 0 }
  }
  const payload = await getPayloadClient()
  const siteUrl = getSiteUrl()
  const { due, awaitingLink } = await loadDueOrders(payload, { now, siteUrl, limit: 10 })
  if (awaitingLink) {
    log(
      SCOPE,
      'info',
      `order sync: ${awaitingLink} order(s) wait until all their products are linked in KeyCRM`,
    )
  }
  const stock = pgStockStore(pgPool(payload))
  let sent = 0
  let failed = 0
  for (const order of due) {
    const r = await syncOrder(
      {
        client: kc(cfg),
        ctx: { sourceId: cfg.sourceId },
        orders: payloadOrderStore(payload),
        stock,
      },
      order,
    )
    if (r.ok) sent += 1
    else failed += 1
  }
  // The post-sync re-read may have changed product numbers → drop the listings.
  if (sent) await revalidateFromWorker(stockTags([]))
  if (due.length) log(SCOPE, 'info', `order sync: ${sent} sent, ${failed} failed`)
  return { sent, failed }
}

// ---------------------------------------------------------------- stock reconcile

async function applyPage(pool: Pool, rows: StockRow[]) {
  return applyStockRows(pgStockStore(pool), rows)
}

const toRows = (data: { id: number; sku: string | null; quantity: number; reserve: number }[]) =>
  data.map((o) => ({ offer_id: o.id, sku: o.sku, in_stock: o.quantity, in_reserve: o.reserve }))

/**
 * Р23. `full=false`: products in stock or reserved, by sku (50 per request).
 * `full=true`: every KeyCRM offer, page by page (limit 50). Drift → log (Telegram
 * is not wired yet), cache dropped for what changed.
 */
export async function runKeycrmReconcile(full: boolean): Promise<{
  checked: number
  changed: number
  missing: number
}> {
  const cfg = keycrmConfig()
  if (!cfg.enabled) return { checked: 0, changed: 0, missing: 0 }
  const payload = await getPayloadClient()
  const pool = pgPool(payload)
  const changed: Awaited<ReturnType<typeof applyStockRows>>['changed'] = []
  const opened: Awaited<ReturnType<typeof applyStockRows>>['opened'] = []
  let checked = 0
  let missing = 0

  if (full) {
    for (let page = 1; page < 1000; page += 1) {
      const res = await getStocks(kc(cfg), { page })
      const data = res?.data ?? []
      if (!data.length) break
      await addReconcilePrices(data)
      const r = await applyPage(pool, toRows(data))
      checked += data.length
      missing += r.unknown.length
      changed.push(...r.changed)
      opened.push(...r.opened)
      if (!res.next_page_url && res.current_page * res.per_page >= res.total) break
    }
  } else {
    // + linked new products still awaiting KeyCRM (batch 26, ARCH §2.4): one
    // with 0 would not be read otherwise, and a stock loaded later must open it.
    const { rows } = await pool.query<{ sku: string }>(
      `SELECT sku FROM products
        WHERE (status = 'in_stock' AND (quantity > 0 OR COALESCE(in_reserve, 0) > 0))
           OR (lifecycle = 'awaiting_keycrm' AND keycrm_offer_id IS NOT NULL
               AND keycrm_issue IS DISTINCT FROM 'mismatch')
        ORDER BY id`,
    )
    // Re-link by sku (owner 14.12): a linked product whose KeyCRM card was
    // replaced (deleted + imported again) moves to the new offer — relink.ts.
    const store = pgStockStore(pool)
    for (const skus of chunk(
      rows.map((r) => r.sku),
      50,
    )) {
      const { data, result: r } = await reconcileChunk({ client: kc(cfg), pool, store }, skus)
      await addReconcilePrices(data)
      checked += skus.length
      missing += skus.length - data.length
      changed.push(...r.changed)
      opened.push(...r.opened)
    }
  }

  if (opened.length) {
    log(SCOPE, 'info', `reconcile: opened ${opened.map((o) => o.sku).join(', ')}`)
    if (!changed.length) await revalidateFromWorker(stockTags(opened))
  }
  if (changed.length) {
    await revalidateFromWorker(stockTags([...changed, ...opened]))
    const sample = changed
      .slice(0, 30)
      .map((c) => `${c.sku} ${c.before.join('/')}→${c.after.join('/')}`)
      .join(', ')
    log(SCOPE, 'warn', `reconcile${full ? ' (full)' : ''}: ${changed.length} drifted — ${sample}`)
  }
  log(
    SCOPE,
    'info',
    `reconcile${full ? ' (full)' : ''}: ${checked} checked, ${changed.length} changed, ${missing} ${full ? 'unknown on site' : 'not in KeyCRM'}`,
  )
  return { checked, changed: changed.length, missing }
}

// ---------------------------------------------------------------- new products

/**
 * Р84 / Р4, brought to batch 26 rules (ARCH §11.3 №1–5, sessions 26.3–26.4).
 * Candidates (`loadNewCandidates('r84')`) — products without a KeyCRM offer and
 * without promId (old Prom products go to KeyCRM by the catalog file, Р75, and
 * are never picked): published new products (`awaiting_keycrm`) except those
 * with a reason that waits for «Повторити»; drafts never; site-made products
 * from before batch 26 (`legacy`, not hidden, not in review) as before; plus
 * linked new products whose path-Б initial stock is still pending.
 * KeyCRM is read completely by sku: a group that could not be read is «не
 * перевірено» — neither linked nor created this pass. The link itself, the
 * stock read, the opening and the path-Б initial stock — `linkVerdicts`, the
 * same as «Прив'язати знайдені» and the file reconcile. A «розбіжність» goes
 * to the list. Not in KeyCRM → NOT created, whatever `feeds.keycrm.autoTransfer`
 * holds: the API creation (26.5) is postponed until after the launch (owner
 * 14.12) — the old creation code was not brought to the batch rules and was
 * removed; the product goes to KeyCRM by the file «Не пов'язані з KeyCRM».
 * KeyCRM is never asked to delete.
 */
/** Old site-made products (before batch 26): picked as before — visible, not in review. */
const LEGACY_R84_SQL = `p.lifecycle = 'legacy' AND p.keycrm_offer_id IS NULL
  AND (p.prom_id IS NULL OR p.prom_id = '') AND p.status <> 'hidden'
  AND COALESCE(p.needs_review, false) = false`

export async function runKeycrmNewProducts(): Promise<{ linked: number; created: number }> {
  const r = await newProductsPass()
  return { linked: r.linked, created: r.created }
}

export type NewProductsStats = {
  linked: number
  created: number
  opened: number
  mismatched: number
  unverified: number
  stockWritten: number
}

/** The Р84 pass with its full counts (the worker tick logs them). */
export async function newProductsPass(): Promise<NewProductsStats> {
  const none: NewProductsStats = {
    linked: 0,
    created: 0,
    opened: 0,
    mismatched: 0,
    unverified: 0,
    stockWritten: 0,
  }
  const cfg = keycrmConfig()
  if (!cfg.enabled) return none
  const payload = await getPayloadClient()
  const pool = pgPool(payload)
  const rows = await loadNewCandidates(pool, 'r84', { limit: 100, orWhere: LEGACY_R84_SQL })
  if (!rows.length) return none
  const out = { ...none }

  // 1) Complete read of KeyCRM by our skus.
  const { verdicts, unverified } = await readAndClassify(kc(cfg), pool, rows)
  out.unverified = unverified.length

  // 2) Link the unambiguous ones, read their stock → open / «немає залишку».
  const linkedBefore = new Set(rows.filter((r) => r.keycrmOfferId != null).map((r) => r.sku))
  const stats = await linkVerdicts(
    { client: kc(cfg), pool, warehouseId: cfg.warehouseId },
    rows,
    verdicts,
    { markMismatch: true },
  )
  out.linked = stats.linked.length
  out.opened = stats.opened.length
  out.stockWritten = stats.stockWritten.length
  out.mismatched = stats.mismatches.filter((m) => !linkedBefore.has(m.sku)).length

  // 3) Not in KeyCRM: never created here (owner 14.12) — they wait for the file.
  const missing = verdicts.filter((v) => v.kind === 'missing').length
  if (missing) {
    log(
      SCOPE,
      'info',
      `new products: ${missing} not in KeyCRM — not created (they go to KeyCRM by the file «Не пов'язані з KeyCRM»)`,
    )
  }

  if (stats.touched.length) await revalidateFromWorker(stockTags(stats.touched))
  if (out.unverified) {
    log(SCOPE, 'warn', `new products: ${out.unverified} not checked (KeyCRM read incomplete)`)
  }
  if (out.linked || out.created || out.mismatched || out.opened || out.stockWritten) {
    log(
      SCOPE,
      'info',
      `new products: ${out.linked} linked, ${out.opened} opened, ${out.stockWritten} initial stock written, ${out.mismatched} mismatch, ${out.created} created`,
    )
  }
  return out
}
