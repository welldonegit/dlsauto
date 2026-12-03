/**
 * Site order → KeyCRM (stage 6 §3). One attempt per call; the worker calls it for
 * due `pending`/`failed` orders every minute. Idempotent through `source_uuid`
 * (= our order number): if KeyCRM already has it («The source uuid has already
 * been taken» — e.g. the response to the first create was lost), the existing
 * order is looked up by `source_uuid` and ours is marked synced with its id.
 * After a successful sync the order's offers are re-read from KeyCRM so the local
 * hold is replaced by KeyCRM's reserve at once (stock-rule.ts). Errors never
 * throw out: they go to `syncError`, the attempt counter grows, the pause grows.
 */
import { log } from '@/integrations/http'

import {
  createOrder,
  findOrderBySourceUuid,
  getStocks,
  isSourceUuidTaken,
  type KeycrmOrder,
} from './api'
import { type KeycrmClient, redact } from './client'
import { mapOrder, type MapContext, type OrderForSync } from './order-map'
import { applyStockRows, type StockStore } from './stock-rule'

/** After this many failed attempts the order shows «Помилка» (still retried). */
export const SYNC_FAIL_AFTER = 5
const MINUTE = 60_000

/** Pause before attempt n+1: 1, 2, 4, 8, 16, 32, then 60 min. */
export function syncBackoffMs(attempts: number): number {
  if (attempts <= 0) return 0
  return Math.min(60 * MINUTE, MINUTE * 2 ** (attempts - 1))
}

export function isSyncDue(attempts: number, lastAttemptAt: number | null, now: number): boolean {
  if (attempts <= 0 || lastAttemptAt == null || !Number.isFinite(lastAttemptAt)) return true
  return now - lastAttemptAt >= syncBackoffMs(attempts)
}

export type OrderSyncStore = {
  markSynced(
    orderId: number | string,
    v: { keycrmId: number; statusId: number | null; syncedAt: string },
  ): Promise<void>
  markError(
    orderId: number | string,
    v: { attempts: number; error: string; failed: boolean },
  ): Promise<void>
}

export type SyncDeps = {
  client: KeycrmClient
  ctx: MapContext
  orders: OrderSyncStore
  stock: StockStore
  now?: () => Date
}

export type SyncResult =
  { ok: true; keycrmId: number; duplicate: boolean } | { ok: false; error: string }

export async function syncOrder(
  deps: SyncDeps,
  order: OrderForSync & { syncAttempts?: number | null },
): Promise<SyncResult> {
  const now = deps.now ?? (() => new Date())
  let created: KeycrmOrder | null = null
  let duplicate = false
  try {
    try {
      created = await createOrder(deps.client, mapOrder(order, deps.ctx))
    } catch (err) {
      if (!isSourceUuidTaken(err)) throw err
      duplicate = true
      created = await findOrderBySourceUuid(deps.client, order.number, deps.ctx.sourceId)
      if (!created) throw new Error('source_uuid taken but the order was not found by it')
    }
    if (!created?.id) throw new Error('KeyCRM returned no order id')
  } catch (err) {
    const attempts = (order.syncAttempts ?? 0) + 1
    const error = redact(String(err instanceof Error ? err.message : err)).slice(0, 500)
    await deps.orders.markError(order.id, {
      attempts,
      error,
      failed: attempts >= SYNC_FAIL_AFTER,
    })
    log('keycrm', 'warn', `order ${order.number} sync attempt ${attempts} failed: ${error}`)
    return { ok: false, error }
  }

  await deps.orders.markSynced(order.id, {
    keycrmId: created.id,
    statusId: created.status_id ?? null,
    syncedAt: now().toISOString(),
  })
  log(
    'keycrm',
    'info',
    `order ${order.number} → KeyCRM #${created.id}${duplicate ? ' (existing)' : ''}`,
  )

  // The local hold is gone now (synced) — take KeyCRM's view of these parts.
  await refreshStock(
    deps.client,
    deps.stock,
    order.items.map((i) => i.sku),
  ).catch((err) =>
    log('keycrm', 'warn', `stock re-read after ${order.number} failed: ${String(err)}`),
  )
  return { ok: true, keycrmId: created.id, duplicate }
}

/** Re-read the given skus from KeyCRM (≤ 50 per request) and apply them. */
export async function refreshStock(client: KeycrmClient, stock: StockStore, skus: string[]) {
  const unique = [...new Set(skus.filter(Boolean))]
  const changed: Awaited<ReturnType<typeof applyStockRows>>['changed'] = []
  for (let i = 0; i < unique.length; i += 50) {
    const page = await getStocks(client, { skus: unique.slice(i, i + 50) })
    const res = await applyStockRows(
      stock,
      (page?.data ?? []).map((o) => ({
        offer_id: o.id,
        sku: o.sku,
        in_stock: o.quantity,
        in_reserve: o.reserve,
      })),
    )
    changed.push(...res.changed)
  }
  return changed
}
