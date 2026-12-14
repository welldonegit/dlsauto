/**
 * Postgres/Payload side of the KeyCRM sync (stage 6). The stock store locks the
 * product row for the whole read-hold-write, so a stock webhook and the post-sync
 * re-read never interleave on one product (the later one recomputes with the
 * hold as it is then). Writes go straight to SQL like the checkout reserve
 * (`src/lib/reserve.ts`): no product hooks, the caller invalidates the cache.
 */
import type { Pool, PoolClient } from 'pg'

import type {
  OrderSyncStore,
  ProductStock,
  StockPatch,
  StockStore,
  StockTx,
} from '@/integrations/keycrm'
import { productTag, TAG } from '@/lib/data'
import type { getPayloadClient } from '@/lib/payload'

type PayloadClient = Awaited<ReturnType<typeof getPayloadClient>>

export function pgPool(payload: PayloadClient): Pool {
  return (payload.db as unknown as { pool: Pool }).pool
}

const COLS =
  'id, sku, slug, quantity, in_reserve, keycrm_offer_id, lifecycle::text AS lifecycle, keycrm_issue::text AS keycrm_issue'

type Row = {
  id: number
  sku: string
  slug: string | null
  quantity: string | number | null
  in_reserve: string | number | null
  keycrm_offer_id: string | number | null
  lifecycle: string | null
  keycrm_issue: string | null
}

const toProduct = (r: Row): ProductStock => ({
  id: r.id,
  sku: r.sku,
  slug: r.slug,
  quantity: Number(r.quantity ?? 0),
  inReserve: Number(r.in_reserve ?? 0),
  keycrmOfferId: r.keycrm_offer_id == null ? null : Number(r.keycrm_offer_id),
  lifecycle: r.lifecycle,
  keycrmIssue: r.keycrm_issue,
})

/**
 * Local hold (stock-rule.ts): parts of site orders KeyCRM does not know yet —
 * not synced (pending/failed), not cancelled, not expired-unpaid.
 */
export const LOCAL_HOLD_SQL = `SELECT COALESCE(SUM(oi.qty), 0) AS hold
   FROM orders_items oi
   JOIN orders o ON o.id = oi._parent_id
  WHERE oi.product_id = $1
    AND COALESCE(o.sync_status, 'pending') IN ('pending', 'failed')
    AND COALESCE(o.status, '') NOT IN ('скасовано', 'не оплачено')`

async function findLocked(
  c: PoolClient,
  ref: { offerId?: number | null; sku?: string | null },
): Promise<ProductStock | null> {
  if (ref.offerId != null) {
    const r = await c.query<Row>(
      `SELECT ${COLS} FROM products WHERE keycrm_offer_id = $1 LIMIT 1 FOR UPDATE`,
      [ref.offerId],
    )
    if (r.rows[0]) return toProduct(r.rows[0])
  }
  if (ref.sku) {
    const r = await c.query<Row>(`SELECT ${COLS} FROM products WHERE sku = $1 FOR UPDATE`, [
      ref.sku,
    ])
    if (r.rows[0]) return toProduct(r.rows[0])
    // A sku we renumbered away from (KeyCRM may still carry the old one).
    const old = await c.query<Row>(
      `SELECT ${COLS} FROM products
        WHERE id = (SELECT parent_id FROM products_texts
                     WHERE path = 'previousSkus' AND text = $1 LIMIT 1)
        FOR UPDATE`,
      [ref.sku],
    )
    if (old.rows[0]) return toProduct(old.rows[0])
  }
  return null
}

export function pgStockStore(pool: Pool): StockStore {
  return {
    async withProduct(ref, fn) {
      const c = await pool.connect()
      try {
        await c.query('BEGIN')
        const p = await findLocked(c, ref)
        if (!p) {
          await c.query('ROLLBACK')
          return null
        }
        const tx: StockTx = {
          async localHold(productId) {
            const r = await c.query<{ hold: string }>(LOCAL_HOLD_SQL, [productId])
            return Number(r.rows[0]?.hold ?? 0)
          },
          async write(productId, patch: StockPatch) {
            // Batch 26: `lifecycle` only ever moves to `open` here; the reason is
            // set / cleared only when the patch says so (`keycrmIssue` present).
            const issueSet = patch.keycrmIssue !== undefined
            await c.query(
              `UPDATE products
                  SET quantity = $2, in_reserve = $3,
                      keycrm_offer_id = COALESCE($4, keycrm_offer_id),
                      lifecycle = COALESCE($5::enum_products_lifecycle, lifecycle),
                      keycrm_issue = CASE WHEN $6 THEN $7::enum_products_keycrm_issue
                                          ELSE keycrm_issue END,
                      keycrm_issue_text = CASE WHEN $6 THEN NULL ELSE keycrm_issue_text END,
                      keycrm_issue_at = CASE WHEN $6 THEN
                                          (CASE WHEN $7::text IS NULL THEN NULL ELSE now() END)
                                        ELSE keycrm_issue_at END,
                      updated_at = now()
                WHERE id = $1`,
              [
                productId,
                patch.quantity,
                patch.inReserve,
                patch.keycrmOfferId ?? null,
                patch.lifecycle ?? null,
                issueSet,
                issueSet ? patch.keycrmIssue : null,
              ],
            )
          },
        }
        const out = await fn(p, tx)
        await c.query('COMMIT')
        return out
      } catch (err) {
        await c.query('ROLLBACK').catch(() => {})
        throw err
      } finally {
        c.release()
      }
    },
  }
}

export function payloadOrderStore(payload: PayloadClient): OrderSyncStore {
  return {
    async markSynced(id, v) {
      await payload.update({
        collection: 'orders',
        id,
        overrideAccess: true,
        data: {
          syncStatus: 'synced',
          keycrmId: String(v.keycrmId),
          ...(v.statusId != null ? { keycrmStatusId: v.statusId } : {}),
          syncedAt: v.syncedAt,
          syncError: null,
        },
      })
    },
    async markError(id, v) {
      await payload.update({
        collection: 'orders',
        id,
        overrideAccess: true,
        data: {
          syncAttempts: v.attempts,
          syncError: v.error,
          ...(v.failed ? { syncStatus: 'failed' as const } : {}),
        },
      })
    },
  }
}

/** Cache tags to drop after stock changed (listings + each product page). */
export function stockTags(changed: { slug?: string | null }[]): string[] {
  const tags = new Set<string>([TAG.products])
  for (const c of changed) if (c.slug) tags.add(productTag(c.slug))
  return [...tags]
}
