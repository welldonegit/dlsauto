import { NextResponse } from 'next/server'

import { sendOrderPaymentNotification } from '@/integrations/email'
import { log } from '@/integrations/http'
import { type MonopayWebhook, verifyWebhookWithRefresh } from '@/integrations/monopay'
import { getSettings } from '@/lib/data'
import { applyMonopayEvent, monopayPubKeyStore } from '@/lib/order-payment'
import { getPayloadClient } from '@/lib/payload'

/**
 * monoPay payment webhook (STAGE_MONOPAY §2). Order of operations:
 *   1. verify the signature against the cached public key (refetched at most once
 *      / 10 min on failure — a bad-signature storm = one key fetch, §5);
 *   2. idempotency + out-of-order protection by `modifiedDate` (a duplicate or a
 *      reordered earlier event is ignored; a later refund/cancel after «success»
 *      still wins);
 *   3. write the order, then respond 200 immediately.
 * Never calls monobank to read status (that is the worker's safety path only, §4).
 */
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const rawBody = await request.text()
  const xSign = request.headers.get('x-sign') ?? ''

  const payload = await getPayloadClient()
  const store = monopayPubKeyStore(payload)

  const valid = await verifyWebhookWithRefresh(rawBody, xSign, store)
  if (!valid) {
    log('monopay', 'warn', 'webhook rejected — invalid signature')
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 })
  }

  let event: MonopayWebhook
  try {
    event = JSON.parse(rawBody) as MonopayWebhook
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 })
  }
  if (!event.invoiceId || !event.status) {
    return NextResponse.json({ error: 'bad payload' }, { status: 400 })
  }

  const found = await payload
    .find({
      collection: 'orders',
      where: { 'payment.monopayInvoiceId': { equals: event.invoiceId } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  const order = found?.docs?.[0]
  if (!order) {
    // Unknown invoice — acknowledge so monobank stops retrying (nothing to do).
    log('monopay', 'warn', `webhook for unknown invoice ${event.invoiceId}`)
    return NextResponse.json({ ok: true })
  }

  const current = order.payment ?? {}
  const decision = applyMonopayEvent(current, {
    status: event.status,
    modifiedDate: event.modifiedDate,
  })
  if (!decision.apply) {
    log('monopay', 'info', `webhook ${event.invoiceId} ${event.status} ignored (dup/out-of-order)`)
    return NextResponse.json({ ok: true })
  }

  await payload.update({
    collection: 'orders',
    id: order.id,
    overrideAccess: true,
    data: { payment: { ...current, ...decision.patch } },
  })

  // Notify the manager once, on the paid transition («письмо менеджеру это
  // показывает», §Поведение). Never blocks the 200.
  if (decision.becamePaid) {
    const settings = await getSettings('uk').catch(() => null)
    await sendOrderPaymentNotification({
      to: settings?.notifyEmail ?? '',
      number: order.number,
      total: order.totals?.total ?? 0,
      paid: true,
    }).catch(() => {})
  }

  log('monopay', 'info', `order ${order.number} → ${event.status} (paid=${decision.patch.paid})`)
  return NextResponse.json({ ok: true })
}
