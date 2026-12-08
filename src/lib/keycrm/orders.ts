/**
 * Orders due for KeyCRM sync (stage 6 §3): `pending`/`failed`, with a real number,
 * not cancelled and not expired-unpaid, whose growing pause has passed
 * (`isSyncDue` over `syncAttempts` and the last write time). Loaded with their
 * products (sku, uk name, main photo) and the pickup point name for the mapping.
 *
 * Gate (owner 08.12): an order goes to KeyCRM only when EVERY product in it is
 * linked (`keycrmOfferId`). A line KeyCRM has no offer for would land as text
 * without a reserve, and once synced the order stops being a local hold while no
 * KeyCRM stock ever arrives for that part — it would stay «Заброньовано» for
 * good. Such an order is skipped untouched: stays `pending`, no attempt counted,
 * no error written, its parts stay in the local hold; it goes in the usual way
 * as soon as all its products are linked. This also lets the integration run
 * with a partially loaded KeyCRM catalog.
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

/** Does any product of the order lack a KeyCRM offer id? (Unloaded product → no.) */
export function awaitsKeycrmLink(o: Order): boolean {
  return (o.items ?? []).some((it) => {
    const p = it.product as Product | number | null | undefined
    return Boolean(p && typeof p === 'object' && p.keycrmOfferId == null)
  })
}

export async function loadDueOrders(
  payload: PayloadClient,
  opts: { now: number; siteUrl: string; limit?: number },
): Promise<{ due: DueOrder[]; awaitingLink: number }> {
  const limit = opts.limit ?? 10
  const due: DueOrder[] = []
  let awaitingLink = 0
  // Every page: orders waiting for a link stay pending and must not crowd the
  // linked ones out of a single first page.
  for (let page = 1; ; page += 1) {
    const res = await payload.find({
      collection: 'orders',
      where: {
        and: [{ syncStatus: { in: ['pending', 'failed'] } }, { number: { not_equals: 'pending' } }],
      },
      sort: 'createdAt',
      limit: 100,
      page,
      depth: 2,
      locale: 'uk',
      overrideAccess: true,
    })
    for (const o of res.docs) {
      if (DEAD.has(o.status ?? '')) continue
      if (awaitsKeycrmLink(o)) {
        awaitingLink += 1
        continue
      }
      if (due.length >= limit) continue
      const last = o.updatedAt ? Date.parse(o.updatedAt) : null
      if (!isSyncDue(Number(o.syncAttempts ?? 0), last, opts.now)) continue
      const mapped = toOrderForSync(o, opts.siteUrl)
      if (mapped) due.push(mapped)
    }
    if (!res.hasNextPage) break
  }
  return { due, awaitingLink }
}
