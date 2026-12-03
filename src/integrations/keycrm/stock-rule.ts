/**
 * Stock from KeyCRM without double counting (stage 6 §4 — the core rule).
 *
 * A site order reserves the part locally at checkout (`quantity -= q`,
 * `inReserve += q`, Р28). Once the order is in KeyCRM, KeyCRM reserves it too and
 * its stock webhook reports `in_stock` / `in_reserve` that ALREADY include our
 * order. Holding the local reserve on top would subtract the part twice.
 *
 * Rule: KeyCRM numbers are absolute and authoritative; the only thing the site
 * adds on top is the LOCAL HOLD — the parts of site orders KeyCRM does not know
 * yet (`syncStatus` pending/failed, not cancelled / expired). So on every stock
 * webhook / reconcile row:
 *
 *   localHold = Σ qty of this product in not-yet-synced live site orders
 *   quantity  = max(0, in_stock − in_reserve − localHold)
 *   inReserve = in_reserve + localHold
 *
 * The moment an order is synced it drops out of `localHold` (KeyCRM holds it
 * now), and the sync re-reads the order's offers from KeyCRM so the product is
 * recomputed at once. A webhook that arrives BEFORE the create-order response
 * still counts our order as local, so the part never comes back to sale in
 * between (at worst it is under-counted until the re-read). With KeyCRM off no
 * webhook/reconcile runs and the checkout reserve works as before.
 */

export type StockRow = {
  offer_id?: number | null
  sku?: string | null
  in_stock: number
  in_reserve: number
}

export type ProductStock = {
  id: number
  sku: string
  slug?: string | null
  quantity: number
  inReserve: number
  keycrmOfferId?: number | null
}

export type StockPatch = { quantity: number; inReserve: number; keycrmOfferId?: number }

/** Transaction handle: the product row is locked for the duration. */
export type StockTx = {
  localHold(productId: number): Promise<number>
  write(productId: number, patch: StockPatch): Promise<void>
}

export type StockStore = {
  /**
   * Find the product (offer id → sku → previousSkus), lock it and run `fn` in one
   * transaction. `null` when no product matches.
   */
  withProduct<T>(
    ref: { offerId?: number | null; sku?: string | null },
    fn: (p: ProductStock, tx: StockTx) => Promise<T>,
  ): Promise<T | null>
}

const nonNeg = (n: unknown): number => {
  const v = Math.floor(Number(n))
  return Number.isFinite(v) && v > 0 ? v : 0
}

export function computeStock(
  inStock: number,
  inReserve: number,
  localHold: number,
): { quantity: number; inReserve: number } {
  const s = nonNeg(inStock)
  const r = nonNeg(inReserve)
  const h = nonNeg(localHold)
  return { quantity: Math.max(0, s - r - h), inReserve: r + h }
}

export type ApplyResult = {
  /** Products whose numbers changed (for cache invalidation and the drift log). */
  changed: {
    id: number
    sku: string
    slug?: string | null
    before: [number, number]
    after: [number, number]
  }[]
  /** Rows with no matching product (logged, acknowledged). */
  unknown: string[]
  unchanged: number
}

/** Apply absolute KeyCRM stock rows (webhook body or a reconcile page). Idempotent. */
export async function applyStockRows(store: StockStore, rows: StockRow[]): Promise<ApplyResult> {
  const out: ApplyResult = { changed: [], unknown: [], unchanged: 0 }
  for (const row of rows) {
    const offerId = Number(row.offer_id) > 0 ? Number(row.offer_id) : null
    const sku = (row.sku ?? '').trim() || null
    const res = await store.withProduct({ offerId, sku }, async (p, tx) => {
      const hold = await tx.localHold(p.id)
      const next = computeStock(row.in_stock, row.in_reserve, hold)
      const linkOffer = offerId != null && p.keycrmOfferId == null
      if (next.quantity === p.quantity && next.inReserve === p.inReserve && !linkOffer) {
        out.unchanged += 1
        return true
      }
      await tx.write(p.id, { ...next, ...(linkOffer ? { keycrmOfferId: offerId } : {}) })
      if (next.quantity !== p.quantity || next.inReserve !== p.inReserve) {
        out.changed.push({
          id: p.id,
          sku: p.sku,
          slug: p.slug,
          before: [p.quantity, p.inReserve],
          after: [next.quantity, next.inReserve],
        })
      } else {
        out.unchanged += 1
      }
      return true
    })
    if (res === null) out.unknown.push(sku ?? `offer:${offerId ?? '?'}`)
  }
  return out
}

/** Webhook body → rows; `null` if the shape is wrong. */
export function parseStockWebhook(body: unknown): StockRow[] | null {
  const list = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && Array.isArray((body as { data?: unknown }).data)
      ? (body as { data: unknown[] }).data
      : null
  if (!list) return null
  const rows: StockRow[] = []
  for (const r of list) {
    if (!r || typeof r !== 'object') return null
    const o = r as Record<string, unknown>
    if (o.in_stock === undefined || o.in_reserve === undefined) return null
    if (o.offer_id == null && (o.sku == null || o.sku === '')) return null
    rows.push({
      offer_id: o.offer_id == null ? null : Number(o.offer_id),
      sku: o.sku == null ? null : String(o.sku),
      in_stock: Number(o.in_stock),
      in_reserve: Number(o.in_reserve),
    })
  }
  return rows
}
