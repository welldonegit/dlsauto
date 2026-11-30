'use server'

import type { Pool } from 'pg'

import { revalidateTag } from 'next/cache'

import type { Locale } from '@/i18n/config'
import { cartLines } from '@/lib/cart-data'
import { TAG } from '@/lib/data'
import { getPayloadClient } from '@/lib/payload'

/**
 * Place an order (prompt §В). Atomically reserves the parts in the DB so two
 * buyers can never take the last one (Р28): a single transaction decrements
 * `quantity` (and bumps `in_reserve`) only `WHERE quantity >= qty` — if any row
 * is already gone the whole transaction rolls back and the order is not created
 * («Цю деталь щойно забрали»). Prices are snapshotted from the server, not the
 * client. The order is saved locally with `syncStatus: 'pending'`; KeyCRM sync
 * lands in stage 6. Reserved parts immediately stop being buyable on the site
 * (products tag revalidated). UTM / email / monoPay invoice are layered on in
 * the §В hardening pass.
 */

export type PlaceOrderItem = { sku: string; qty: number }
export type PlaceOrderInput = {
  items: PlaceOrderItem[]
  customer: { name: string; phone: string; email?: string }
  delivery: {
    type: 'np' | 'delivery' | 'pickup'
    city?: string
    cityRef?: string
    branch?: string
    pointId?: number
  }
  payment: 'card' | 'cod' | 'prepayment'
  comment?: string
  locale: Locale
}

export type PlaceOrderResult =
  | { ok: true; number: string }
  | { ok: false; error: 'sold'; soldSkus: string[] }
  | { ok: false; error: 'empty' | 'invalid' | 'server' }

function pool(payload: Awaited<ReturnType<typeof getPayloadClient>>): Pool {
  // The postgres adapter exposes the node-postgres pool; typed loosely here.
  return (payload.db as unknown as { pool: Pool }).pool
}

/** Atomically reserve all lines in one transaction. Returns the SKUs that could
 * not be reserved (already gone); empty array = full success. */
async function reserve(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  lines: { sku: string; qty: number }[],
): Promise<string[]> {
  const client = await pool(payload).connect()
  const sold: string[] = []
  try {
    await client.query('BEGIN')
    for (const line of lines) {
      const res = await client.query(
        `UPDATE products
         SET quantity = quantity - $2,
             in_reserve = COALESCE(in_reserve, 0) + $2
         WHERE sku = $1 AND status = 'in_stock' AND quantity >= $2
         RETURNING id`,
        [line.sku, line.qty],
      )
      if (res.rowCount === 0) sold.push(line.sku)
    }
    if (sold.length) {
      await client.query('ROLLBACK')
      return sold
    }
    await client.query('COMMIT')
    return []
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  if (!input.items?.length) return { ok: false, error: 'empty' }
  if (
    !input.customer?.name?.trim() ||
    (input.customer.phone ?? '').replace(/\D/g, '').length < 10
  ) {
    return { ok: false, error: 'invalid' }
  }

  const payload = await getPayloadClient()

  // Authoritative server snapshot: real price + availability + max qty per SKU.
  const lines = await cartLines(
    input.items.map((i) => i.sku),
    input.locale,
  )
  const bySku = new Map(lines.map((l) => [l.sku, l]))

  // Any requested SKU that is not in stock right now → «щойно забрали».
  const soldPre: string[] = []
  const toReserve: { sku: string; qty: number; price: number }[] = []
  for (const item of input.items) {
    const line = bySku.get(item.sku)
    if (!line || line.availability !== 'in_stock' || line.maxQty < 1) {
      soldPre.push(item.sku)
      continue
    }
    const qty = Math.max(1, Math.min(Math.round(item.qty), line.maxQty))
    toReserve.push({ sku: item.sku, qty, price: line.price })
  }
  if (soldPre.length) return { ok: false, error: 'sold', soldSkus: soldPre }
  if (!toReserve.length) return { ok: false, error: 'empty' }

  // Atomic reservation (Р28). A race-loser gets 'sold' and no order.
  let soldRace: string[]
  try {
    soldRace = await reserve(payload, toReserve)
  } catch {
    return { ok: false, error: 'server' }
  }
  if (soldRace.length) return { ok: false, error: 'sold', soldSkus: soldRace }

  const subtotal = toReserve.reduce((s, r) => s + r.price * r.qty, 0)

  // Map reserved SKUs back to product ids for the order items.
  const idBySku = new Map<string, number>()
  const prodRes = await payload.find({
    collection: 'products',
    where: { sku: { in: toReserve.map((r) => r.sku) } },
    limit: 200,
    depth: 0,
  })
  for (const p of prodRes.docs) idBySku.set(p.sku, p.id)

  try {
    const created = await payload.create({
      collection: 'orders',
      data: {
        number: 'pending',
        syncStatus: 'pending',
        items: toReserve.map((r) => ({
          product: idBySku.get(r.sku) ?? null,
          price: r.price * r.qty,
        })),
        customer: {
          name: input.customer.name.trim(),
          phone: input.customer.phone,
          email: input.customer.email || undefined,
        },
        delivery: {
          type: input.delivery.type,
          warehouse: input.delivery.branch || undefined,
          point: input.delivery.pointId ?? undefined,
          address: input.delivery.city || undefined,
        },
        payment: { type: input.payment, paid: false },
        totals: { subtotal, total: subtotal },
        comment: input.comment || undefined,
      },
    })
    const number = `DLS-${100000 + Number(created.id)}`
    await payload.update({ collection: 'orders', id: created.id, data: { number } })

    // Reserved parts are no longer buyable — refresh the cached listings now.
    revalidateTag(TAG.products, { expire: 0 })

    return { ok: true, number }
  } catch {
    return { ok: false, error: 'server' }
  }
}
