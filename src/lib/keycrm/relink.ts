/**
 * Re-link by sku in the 30-min reconcile (owner 14.12: the sku is the key of
 * the link, the stored offer id only a hint). Case 14.12: three cards made by
 * the file were deleted in KeyCRM and the same file imported again — the new
 * cards got new offer ids, the site kept the old ones.
 *
 * Rule: a linked product whose exact sku has exactly ONE non-archived offer in
 * KeyCRM (not linked to another product of ours — `classifyOffers` «link»)
 * with an id other than the stored one → `keycrmOfferId` / `keycrmProductId`
 * are rewritten and the stock is taken from KeyCRM the usual way
 * (`applyStockRows`). Not a «розбіжність»; the path-Б initial stock is never
 * written here (no KeyCRM write at all). Two offers, archived, case only →
 * left as it is, one log line; no card with the sku at all → one log line.
 *
 * Cost: KeyCRM `GET /offers` only for «suspects» — linked products of the
 * chunk whose stored offer is not in the stocks answer under their sku, or
 * whose sku comes there with another offer too (normally none).
 */
import type { Pool } from 'pg'

import { log } from '@/integrations/http'
import {
  applyStockRows,
  type ApplyResult,
  getStocks,
  type KeycrmClient,
  type OfferStock,
  type OfferVerdict,
  type StockRow,
  type StockStore,
} from '@/integrations/keycrm'

import { readAndClassify } from './new-products'

const SCOPE = 'keycrm'

export type LinkedRef = { id: number; sku: string; keycrmOfferId: number }

export type RelinkDecision =
  | { kind: 'same'; sku: string }
  | {
      kind: 'relink'
      id: number
      sku: string
      fromOfferId: number
      offerId: number
      productId: number
    }
  | { kind: 'conflict'; sku: string; text: string }
  | { kind: 'missing'; sku: string }

/** Per linked product, given the verdicts of a complete KeyCRM read by sku. */
export function decideRelinks(products: LinkedRef[], verdicts: OfferVerdict[]): RelinkDecision[] {
  const bySku = new Map(verdicts.map((v) => [v.sku, v]))
  const out: RelinkDecision[] = []
  for (const p of products) {
    const v = bySku.get(p.sku)
    if (!v) continue // not read completely — «не перевірено», next pass
    if (v.kind === 'missing') out.push({ kind: 'missing', sku: p.sku })
    else if (v.kind === 'mismatch') out.push({ kind: 'conflict', sku: p.sku, text: v.text })
    else if (v.offerId === p.keycrmOfferId) out.push({ kind: 'same', sku: p.sku })
    else
      out.push({
        kind: 'relink',
        id: p.id,
        sku: p.sku,
        fromOfferId: p.keycrmOfferId,
        offerId: v.offerId,
        productId: v.productId,
      })
  }
  return out
}

/** Read KeyCRM by the skus of `products`, rewrite the ids where the rule says so. */
export async function relinkBySku(
  deps: { client: KeycrmClient; pool: Pool },
  products: LinkedRef[],
): Promise<{ relinked: Extract<RelinkDecision, { kind: 'relink' }>[] }> {
  const relinked: Extract<RelinkDecision, { kind: 'relink' }>[] = []
  if (!products.length) return { relinked }
  const { verdicts, unverified } = await readAndClassify(deps.client, deps.pool, products)
  for (const d of decideRelinks(products, verdicts)) {
    if (d.kind === 'relink') {
      const r = await deps.pool.query(
        `UPDATE products SET keycrm_offer_id = $2, keycrm_product_id = $3, updated_at = now()
          WHERE id = $1 AND keycrm_offer_id = $4`,
        [d.id, d.offerId, d.productId, d.fromOfferId],
      )
      if (r.rowCount) relinked.push(d)
    } else if (d.kind === 'conflict') {
      log(SCOPE, 'warn', `relink: ${d.sku} — not relinked: ${d.text}`)
    } else if (d.kind === 'missing') {
      log(SCOPE, 'info', `relink: ${d.sku} — no KeyCRM card with this sku`)
    }
  }
  if (unverified.length)
    log(SCOPE, 'warn', `relink: ${unverified.length} not checked (KeyCRM read incomplete)`)
  if (relinked.length)
    log(
      SCOPE,
      'info',
      `relink: ${relinked.map((d) => `${d.sku} offer ${d.fromOfferId}→${d.offerId}`).join(', ')}`,
    )
  return { relinked }
}

const stockRow = (o: OfferStock): StockRow => ({
  offer_id: o.id,
  sku: o.sku,
  in_stock: o.quantity,
  in_reserve: o.reserve,
})

/**
 * One chunk (≤ 50 skus) of the 30-min reconcile: stocks by sku, re-link the
 * suspects, then the stock rule. A stocks row of a re-linked sku from another
 * offer (the old card, if KeyCRM still answers it) is left out.
 */
export async function reconcileChunk(
  deps: { client: KeycrmClient; pool: Pool; store: StockStore },
  skus: string[],
): Promise<{ data: OfferStock[]; result: ApplyResult; relinked: string[] }> {
  const res = await getStocks(deps.client, { skus })
  const data = res?.data ?? []
  let rows = data.map(stockRow)
  let relinked: string[] = []
  try {
    const { rows: linked } = await deps.pool.query<{
      id: number
      sku: string
      keycrm_offer_id: string | number
    }>(
      `SELECT id, sku, keycrm_offer_id FROM products
        WHERE sku = ANY($1::text[]) AND keycrm_offer_id IS NOT NULL`,
      [skus],
    )
    const suspects = linked
      .map((r) => ({ id: r.id, sku: r.sku, keycrmOfferId: Number(r.keycrm_offer_id) }))
      .filter((p) => {
        const mine = data.filter((d) => (d.sku ?? '').trim() === p.sku)
        return (
          !mine.some((d) => d.id === p.keycrmOfferId) || mine.some((d) => d.id !== p.keycrmOfferId)
        )
      })
    if (suspects.length) {
      const r = await relinkBySku(deps, suspects)
      const now = new Map(r.relinked.map((d) => [d.sku, d.offerId]))
      relinked = [...now.keys()]
      rows = rows.filter((row) => {
        const want = now.get((row.sku ?? '').trim())
        return want == null || row.offer_id === want
      })
    }
  } catch (err) {
    // The stock is still applied as before; the re-link is tried next pass.
    log(SCOPE, 'warn', `relink failed: ${String(err)}`)
  }
  const result = await applyStockRows(deps.store, rows)
  return { data, result, relinked }
}
