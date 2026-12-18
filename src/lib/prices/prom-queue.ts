/**
 * Prom price queue (Р92, STAGE_PRICE_SYNC_1 step 4): a price change of a
 * product with a promId puts its `price-pushes` row to `pending` (one row per
 * product; a new change resets the attempts). The worker sends it
 * (src/worker/price-sync.ts). Not queued: products whose Prom listing has no
 * plain UAH price — review reasons `price_from` («Ціна від», 74 listings) and
 * `currency` (PJW99-0051 in USD), owner 18.12: the client fixes them himself.
 */
import type { PayloadRequest } from 'payload'

import { isPromPricePush } from './config'

type Doc = {
  id?: number | string
  price?: unknown
  promId?: unknown
  reviewReasons?: unknown
}

/** Review reasons that keep a product's price off Prom. */
export const PROM_PRICE_SKIP_REASONS: ReadonlySet<string> = new Set(['price_from', 'currency'])

export function promPriceSkipped(doc: Doc): boolean {
  const reasons = Array.isArray(doc.reviewReasons) ? doc.reviewReasons : []
  return reasons.some((r) => PROM_PRICE_SKIP_REASONS.has(String(r)))
}

/** Whether this write should send the product's price to Prom. */
export function needsPromPush(
  doc: Doc,
  previousDoc: Doc | undefined,
  operation: 'create' | 'update',
): boolean {
  if (operation !== 'update' || !previousDoc) return false
  if (!String(doc.promId ?? '').trim()) return false
  if (promPriceSkipped(doc)) return false
  return Number(doc.price) !== Number(previousDoc.price)
}

/** Put the product's row to `pending` (create it on the first change). */
export async function queuePromPrice(req: PayloadRequest, productId: number, now = new Date()) {
  const data = {
    status: 'pending' as const,
    attempts: 0,
    nextAttemptAt: now.toISOString(),
    lastError: null,
  }
  const found = await req.payload.find({
    collection: 'price-pushes',
    where: { product: { equals: productId } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })
  const row = found.docs[0]
  if (row) {
    await req.payload.update({
      collection: 'price-pushes',
      id: row.id,
      data,
      depth: 0,
      overrideAccess: true,
      req,
    })
  } else {
    await req.payload.create({
      collection: 'price-pushes',
      data: { product: productId, ...data },
      depth: 0,
      overrideAccess: true,
      req,
    })
  }
}

/** Products `afterChange`: queue the price for Prom (behind PROM_PRICE_PUSH). */
export async function promPriceAfterChange(args: {
  doc: Doc
  previousDoc?: Doc
  operation: 'create' | 'update'
  req: PayloadRequest
}): Promise<void> {
  if (!isPromPricePush()) return
  if (!needsPromPush(args.doc, args.previousDoc, args.operation)) return
  await queuePromPrice(args.req, Number(args.doc.id))
}
