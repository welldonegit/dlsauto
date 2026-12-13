/**
 * KeyCRM worker jobs (stage 6 §6). All behind `KEYCRM_ENABLED` (off → every job
 * returns at once, nothing is sent). All calls share the process-wide limiter
 * (≥ 3 s apart, Р22), so jobs simply queue behind each other.
 *  - order sync (every minute): due pending/failed orders whose products are all
 *    linked (keycrmOfferId) → POST /order; the rest wait untouched (orders.ts);
 *  - stock reconcile (every 30 min: products in stock or reserved; nightly: all
 *    offers, page by page) through the same stock rule as the webhook (Р23);
 *  - new products (every 10 min): a published product without keycrmOfferId and
 *    without promId (= created on the site, Р73/Р84) → link if KeyCRM already has
 *    the sku, else create (POST /products/import, ≤ 100) and set its stock
 *    (PUT /offers/stocks), then store the ids.
 * Cache: the worker cannot drop Next's cache itself → `revalidateFromWorker`.
 */
import type { Pool } from 'pg'

import { log } from '@/integrations/http'
import {
  applyStockRows,
  chunk,
  createKeycrmClient,
  getOffers,
  getStocks,
  importProducts,
  type KeycrmClient,
  keycrmConfig,
  type KeycrmConfig,
  setStocks,
  type StockRow,
  syncOrder,
} from '@/integrations/keycrm'
import { getSiteUrl } from '@/lib/env'
import { loadKeycrmCatalogItems } from '@/lib/feeds/keycrm-catalog'
import { payloadOrderStore, pgPool, pgStockStore, stockTags } from '@/lib/keycrm/db'
import { loadDueOrders } from '@/lib/keycrm/orders'
import { revalidateFromWorker } from '@/lib/keycrm/revalidate'
import { getPayloadClient } from '@/lib/payload'

const SCOPE = 'keycrm'

let client: KeycrmClient | null = null
function kc(cfg: KeycrmConfig): KeycrmClient {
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
  let checked = 0
  let missing = 0

  if (full) {
    for (let page = 1; page < 1000; page += 1) {
      const res = await getStocks(kc(cfg), { page })
      const data = res?.data ?? []
      if (!data.length) break
      const r = await applyPage(pool, toRows(data))
      checked += data.length
      missing += r.unknown.length
      changed.push(...r.changed)
      if (!res.next_page_url && res.current_page * res.per_page >= res.total) break
    }
  } else {
    const { rows } = await pool.query<{ sku: string }>(
      `SELECT sku FROM products
        WHERE status = 'in_stock' AND (quantity > 0 OR COALESCE(in_reserve, 0) > 0)
        ORDER BY id`,
    )
    for (const skus of chunk(
      rows.map((r) => r.sku),
      50,
    )) {
      const res = await getStocks(kc(cfg), { skus })
      const data = res?.data ?? []
      const r = await applyPage(pool, toRows(data))
      checked += skus.length
      missing += skus.length - data.length
      changed.push(...r.changed)
    }
  }

  if (changed.length) {
    await revalidateFromWorker(stockTags(changed))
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
 * Р84 / Р4. Only products created on the site (no promId — old Prom products go
 * to KeyCRM by the catalog file, Р75) that are published and have no offer id.
 * Drafts of «Імпорт товарів» (`lifecycle = draft`, batch 26) are never sent —
 * the selection by life cycle replaces this in 26.3 (ARCH §11.3 №1).
 * A sku KeyCRM already has is only linked (never re-created, never re-stocked);
 * a missing one is created, stocked with quantity + inReserve (the physical
 * count: our local hold is part of it, KeyCRM reserves it when the order syncs)
 * and linked.
 */
export async function runKeycrmNewProducts(): Promise<{ linked: number; created: number }> {
  const cfg = keycrmConfig()
  if (!cfg.enabled) return { linked: 0, created: 0 }
  if (!cfg.warehouseId) {
    log(SCOPE, 'warn', 'new products skipped: KEYCRM_WAREHOUSE_ID is not set')
    return { linked: 0, created: 0 }
  }
  const payload = await getPayloadClient()
  const pool = pgPool(payload)
  const { rows } = await pool.query<{
    id: number
    sku: string
    quantity: string
    in_reserve: string
  }>(
    `SELECT id, sku, quantity, in_reserve FROM products
      WHERE keycrm_offer_id IS NULL AND status <> 'hidden'
        AND COALESCE(needs_review, false) = false
        AND (prom_id IS NULL OR prom_id = '')
        AND lifecycle <> 'draft'
      ORDER BY id LIMIT 100`,
  )
  if (!rows.length) return { linked: 0, created: 0 }

  const link = async (offers: { id: number; product_id: number; sku: string | null }[]) => {
    let n = 0
    for (const o of offers) {
      if (!o.sku) continue
      const r = await pool.query(
        `UPDATE products SET keycrm_offer_id = $2, keycrm_product_id = $3
          WHERE sku = $1 AND keycrm_offer_id IS NULL`,
        [o.sku, o.id, o.product_id],
      )
      n += r.rowCount ?? 0
    }
    return n
  }
  const findOffers = async (skus: string[]) => {
    const found: { id: number; product_id: number; sku: string | null }[] = []
    for (const part of chunk(skus, 50))
      found.push(...((await getOffers(kc(cfg), { skus: part }))?.data ?? []))
    return found
  }

  // 1) Already in KeyCRM → link only.
  const existing = await findOffers(rows.map((r) => r.sku))
  let linked = await link(existing)
  const have = new Set(existing.map((o) => o.sku))
  const toCreate = rows.filter((r) => !have.has(r.sku))
  if (!toCreate.length) {
    if (linked) log(SCOPE, 'info', `new products: ${linked} linked`)
    return { linked, created: 0 }
  }

  // 2) Create the missing ones (name, sku, price, description, photos — as the catalog file).
  const items = await loadKeycrmCatalogItems(payload, {
    where: { id: { in: toCreate.map((r) => r.id) } },
  })
  await importProducts(
    kc(cfg),
    items.map((i) => ({
      name: i.name,
      sku: i.sku,
      price: i.price,
      currency_code: 'UAH',
      description: i.description,
      pictures: i.photoUrls.slice(0, 6),
    })),
  )
  const created = await findOffers(toCreate.map((r) => r.sku))
  const createdSkus = new Set(created.map((o) => o.sku))
  const stocks = toCreate
    .filter((r) => createdSkus.has(r.sku))
    .map((r) => ({ sku: r.sku, quantity: Number(r.quantity ?? 0) + Number(r.in_reserve ?? 0) }))
  if (stocks.length) await setStocks(kc(cfg), cfg.warehouseId, stocks)
  linked += await link(created)
  const lost = toCreate.filter((r) => !createdSkus.has(r.sku)).map((r) => r.sku)
  if (lost.length) {
    log(
      SCOPE,
      'error',
      `new products: created but not visible yet, stock NOT set: ${lost.join(', ')}`,
    )
  }
  log(SCOPE, 'info', `new products: ${created.length} created + stocked, ${linked} linked`)
  return { linked, created: created.length }
}
