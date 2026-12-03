import { NextResponse } from 'next/server'
import type { Where } from 'payload'

import { log } from '@/integrations/http'
import {
  decideOrderPatch,
  keycrmConfig,
  ORDER_SECRET_HEADER,
  parseOrderWebhook,
  secretMatches,
} from '@/integrations/keycrm'
import { getPayloadClient } from '@/lib/payload'

/**
 * KeyCRM order-status webhook (stage 6 §5, KEYCRM_PLAN §2.5): the automation
 * trigger «Відправити HTTP запит» on order status / payment status change. The
 * secret travels in `X-DLS-Webhook-Secret` (constant-time compare; wrong, unset
 * or KeyCRM off → 404). Order found by `source_uuid` (= our number) or keycrmId.
 * Status by group (§3.2), paid on paid/overpaid; a stale retry (older
 * `status_changed_at`) is ignored (Р87). Stock is NOT touched — the stock webhook
 * does that (Р19). 2xx only after the write; an unknown order → 2xx (logged), so
 * KeyCRM does not alert on orders from other sources.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const cfg = keycrmConfig()
  if (
    !cfg.enabled ||
    !secretMatches(request.headers.get(ORDER_SECRET_HEADER), cfg.orderWebhookSecret)
  ) {
    return new NextResponse(null, { status: 404, headers: NO_STORE })
  }

  const ctx = parseOrderWebhook(await request.json().catch(() => undefined))
  if (!ctx) return NextResponse.json({ error: 'bad payload' }, { status: 400, headers: NO_STORE })

  const payload = await getPayloadClient()
  try {
    const or: Where[] = []
    if (ctx.source_uuid) or.push({ number: { equals: ctx.source_uuid } })
    if (ctx.id != null) or.push({ keycrmId: { equals: String(ctx.id) } })
    const found = await payload.find({
      collection: 'orders',
      where: { or },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const order = found.docs[0]
    if (!order) {
      log('keycrm', 'info', `order webhook: no site order for KeyCRM #${ctx.id ?? '?'}`)
      return NextResponse.json({ ok: true }, { headers: NO_STORE })
    }

    const patch = decideOrderPatch(
      {
        status: order.status,
        keycrmId: order.keycrmId,
        keycrmStatusId: order.keycrmStatusId,
        keycrmStatusChangedAt: order.keycrmStatusChangedAt,
        paid: order.payment?.paid,
      },
      ctx,
    )
    if (!patch) {
      log('keycrm', 'info', `order webhook: ${order.number} ${ctx.event} ignored (dup/stale)`)
      return NextResponse.json({ ok: true }, { headers: NO_STORE })
    }

    const { paid, ...rest } = patch
    await payload.update({
      collection: 'orders',
      id: order.id,
      overrideAccess: true,
      data: { ...rest, ...(paid ? { payment: { ...(order.payment ?? {}), paid: true } } : {}) },
    })
    log('keycrm', 'info', `order webhook: ${order.number} → ${JSON.stringify(Object.keys(patch))}`)
    return NextResponse.json({ ok: true }, { headers: NO_STORE })
  } catch (err) {
    // 5xx → KeyCRM retries (1/5/15 min) with the same snapshot; the stale check
    // keeps an older retry from overwriting a newer status.
    log('keycrm', 'error', `order webhook failed: ${String(err)}`)
    return NextResponse.json({ error: 'server' }, { status: 500, headers: NO_STORE })
  }
}
