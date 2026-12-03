/**
 * Orders due for KeyCRM sync (stage 6 §3): `pending`/`failed`, with a real number,
 * not cancelled and not expired-unpaid, whose growing pause has passed
 * (`isSyncDue` over `syncAttempts` and the last write time). Loaded with their
 * products (sku, uk name, main photo) and the pickup point name for the mapping.
 */
import { isSyncDue, type OrderForSync } from '@/integrations/keycrm'
import { productPhotoUrls } from '@/lib/feeds/keycrm-catalog'
import type { getPayloadClient } from '@/lib/payload'
import type { Order, Product } from '@/payload-types'

type PayloadClient = Awaited<ReturnType<typeof getPayloadClient>>

const DEAD = new Set(['скасовано', 'не оплачено'])

export type DueOrder = OrderForSync & { syncAttempts: number }

export function toOrderForSync(o: Order, siteUrl: string): DueOrder | null {
  const items: OrderForSync['items'] = []
  for (const it of o.items ?? []) {
    const p = it.product as Product | number | null | undefined
    if (!p || typeof p !== 'object' || !p.sku) return null // product not loaded → skip this round
    items.push({
      sku: p.sku,
      name: p.name,
      price: Number(it.price ?? p.price ?? 0),
      qty: Number(it.qty ?? 1),
      picture: productPhotoUrls(p, siteUrl)[0] ?? null,
    })
  }
  if (!items.length) return null
  const point = o.delivery?.point
  return {
    id: o.id,
    number: o.number,
    createdAt: o.createdAt,
    customer: o.customer ?? null,
    items,
    delivery: {
      type: o.delivery?.type ?? null,
      address: o.delivery?.address ?? null,
      warehouse: o.delivery?.warehouse ?? null,
      warehouseRef: o.delivery?.warehouseRef ?? null,
      pointName: point && typeof point === 'object' ? point.name : null,
    },
    payment: o.payment ?? null,
    totals: o.totals ?? null,
    utm: o.utm ?? null,
    comment: o.comment ?? null,
    syncAttempts: Number(o.syncAttempts ?? 0),
  }
}

export async function loadDueOrders(
  payload: PayloadClient,
  opts: { now: number; siteUrl: string; limit?: number },
): Promise<DueOrder[]> {
  const res = await payload.find({
    collection: 'orders',
    where: {
      and: [{ syncStatus: { in: ['pending', 'failed'] } }, { number: { not_equals: 'pending' } }],
    },
    sort: 'createdAt',
    limit: 100,
    depth: 2,
    locale: 'uk',
    overrideAccess: true,
  })
  const out: DueOrder[] = []
  for (const o of res.docs) {
    if (DEAD.has(o.status ?? '')) continue
    const last = o.updatedAt ? Date.parse(o.updatedAt) : null
    if (!isSyncDue(Number(o.syncAttempts ?? 0), last, opts.now)) continue
    const mapped = toOrderForSync(o, opts.siteUrl)
    if (mapped) out.push(mapped)
    if (out.length >= (opts.limit ?? 10)) break
  }
  return out
}
