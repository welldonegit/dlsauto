import type { Pool } from 'pg'

import { revalidateTag } from 'next/cache'

import { TAG } from '@/lib/data'
import type { getPayloadClient } from '@/lib/payload'
import { restoreLines } from '@/lib/reserve'

/**
 * Cancel an order (owner 30.11). Returns its reserved parts to sale (restoreLines)
 * and sets status «скасовано»; the products cache is invalidated so the parts are
 * buyable again on the next request. Idempotent — a second cancel is a no-op
 * (`already`). Called from the admin «Скасувати замовлення» action (manager+).
 * Only for an order KeyCRM does not have yet (Р82): a synced order is cancelled
 * in KeyCRM — the status comes back by webhook, the stock by the stock webhook
 * (`synced`, nothing changed here).
 */
export type CancelResult = 'ok' | 'already' | 'notfound' | 'synced'

type PayloadClient = Awaited<ReturnType<typeof getPayloadClient>>

export async function cancelOrder(
  payload: PayloadClient,
  id: string | number,
): Promise<CancelResult> {
  const order = await payload.findByID({ collection: 'orders', id, depth: 0 }).catch(() => null)
  if (!order) return 'notfound'
  if (order.status === 'скасовано') return 'already'
  if (order.syncStatus === 'synced') return 'synced'

  const lines = (order.items ?? [])
    .map((it) => {
      const pid = typeof it.product === 'object' && it.product ? it.product.id : it.product
      return { productId: Number(pid), qty: it.qty ?? 1 }
    })
    .filter((l) => l.productId)

  const pool = (payload.db as unknown as { pool: Pool }).pool
  const client = await pool.connect()
  try {
    await restoreLines(client, lines)
  } finally {
    client.release()
  }

  await payload.update({
    collection: 'orders',
    id,
    data: { status: 'скасовано' },
    overrideAccess: true,
  })
  try {
    revalidateTag(TAG.products, { expire: 0 }) // restored parts become buyable again
  } catch {
    // outside a request scope (CLI/worker) revalidateTag is a no-op (ADR 006)
  }
  return 'ok'
}

type OrderItems = { items?: ({ product?: unknown; qty?: number | null } | null)[] | null }

function orderLines(order: OrderItems): { productId: number; qty: number }[] {
  return (order.items ?? [])
    .map((it) => {
      const prod = it?.product
      const pid = typeof prod === 'object' && prod ? (prod as { id?: number }).id : prod
      return { productId: Number(pid), qty: it?.qty ?? 1 }
    })
    .filter((l) => l.productId)
}

/**
 * Expire an unpaid monoPay order (STAGE_MONOPAY §4, owner decision). When the
 * invoice validity has lapsed and the last known status is not «success», the
 * worker releases the reserve (parts become buyable again), marks the order
 * «не оплачено» and the invoice `expired` — WITHOUT calling monobank. Idempotent:
 * an order already «не оплачено» is a no-op. The manager email is sent by the
 * caller (worker), which has the recipient from settings.
 * An order already in KeyCRM (Р83) keeps its reserve and status — only the invoice
 * is marked `expired` (`kept`); the manager decides in KeyCRM.
 */
export async function expireUnpaidOrder(
  payload: PayloadClient,
  order: OrderItems & {
    id: number | string
    status?: string | null
    syncStatus?: string | null
    payment?: unknown
  },
): Promise<'ok' | 'already' | 'kept'> {
  if (order.status === 'не оплачено') return 'already'
  if (order.syncStatus === 'synced') {
    const payment = (order.payment as Record<string, unknown>) ?? {}
    await payload.update({
      collection: 'orders',
      id: order.id,
      overrideAccess: true,
      data: { payment: { ...payment, monopayStatus: 'expired' } },
    })
    return 'kept'
  }

  const pool = (payload.db as unknown as { pool: Pool }).pool
  const client = await pool.connect()
  try {
    await restoreLines(client, orderLines(order))
  } finally {
    client.release()
  }

  const payment = (order.payment as Record<string, unknown>) ?? {}
  await payload.update({
    collection: 'orders',
    id: order.id,
    overrideAccess: true,
    data: { status: 'не оплачено', payment: { ...payment, monopayStatus: 'expired' } },
  })
  try {
    revalidateTag(TAG.products, { expire: 0 })
  } catch {
    // worker/CLI — no request scope (ADR 006)
  }
  return 'ok'
}
