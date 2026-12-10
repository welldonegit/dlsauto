import { sendOrderPaymentNotification } from '@/integrations/email'
import { log } from '@/integrations/http'
import {
  getInvoiceStatus as realGetInvoiceStatus,
  type MonopayStatus,
  MonopayRateLimitedError,
} from '@/integrations/monopay'
import { getSettings } from '@/lib/data'
import { stockTags } from '@/lib/keycrm/db'
import { revalidateFromWorker } from '@/lib/keycrm/revalidate'
import { expireUnpaidOrder } from '@/lib/order-cancel'
import { applyMonopayEvent } from '@/lib/order-payment'
import { getPayloadClient } from '@/lib/payload'
import { isInvoiceExpired, isSafetyCheckDue } from '@/lib/rules/monopay-schedule'

/**
 * monoPay reconcile job (STAGE_MONOPAY §4, owner decision). Runs in the worker
 * every 5 min over OUR DB only:
 *  - an expired, unpaid invoice (last status ≠ success) → release the reserve,
 *    mark the order «не оплачено» and notify the manager — NO monobank call;
 *  - an invoice with no webhook for >10 min → at most three status reads from
 *    monobank (~10 / 30 min / before expiry), the attempt schedule in
 *    `monopay-schedule.ts`; a 429 is skipped (never retried) but still counts.
 * Released reserves make parts buyable again: the worker has no Next cache of
 * its own, so once per run with at least one release it asks the web process to
 * drop the products cache (`revalidateFromWorker`, like the KeyCRM jobs).
 * Deps are injectable for completeness; the worker passes none.
 */
export type ReconcileDeps = {
  now?: number
  getInvoiceStatus?: typeof realGetInvoiceStatus
  revalidate?: (tags: string[]) => Promise<void>
}

export async function runMonopayReconcile(deps: ReconcileDeps = {}): Promise<{
  open: number
  checked: number
  expired: number
}> {
  const payload = await getPayloadClient()
  const now = deps.now ?? Date.now()
  const getInvoiceStatus = deps.getInvoiceStatus ?? realGetInvoiceStatus
  const revalidate = deps.revalidate ?? revalidateFromWorker

  const res = await payload
    .find({
      collection: 'orders',
      where: {
        and: [
          { 'payment.monopayInvoiceId': { exists: true } },
          { 'payment.paid': { not_equals: true } },
          { 'payment.monopayStatus': { in: ['created', 'processing', 'hold'] } },
          { status: { not_in: ['скасовано', 'не оплачено'] } },
        ],
      },
      limit: 100,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  const orders = res?.docs ?? []

  const settings = await getSettings('uk').catch(() => null)
  const notifyTo = settings?.notifyEmail ?? ''

  let checked = 0
  let expired = 0
  let released = 0

  for (const order of orders) {
    const p = (order.payment ?? {}) as {
      monopayInvoiceId?: string | null
      monopayValidUntil?: string | null
      monopayStatus?: MonopayStatus | null
      monopayStatusChecks?: number | null
      paid?: boolean | null
      monopayModifiedDate?: string | null
    }
    const validUntil = p.monopayValidUntil ? Date.parse(p.monopayValidUntil) : NaN
    const createdAt = order.createdAt ? Date.parse(order.createdAt) : now
    const total = order.totals?.total ?? 0

    // Expiry — no bank call (unless the last known status is «success»).
    if (isInvoiceExpired(now, validUntil) && p.monopayStatus !== 'success') {
      const r = await expireUnpaidOrder(payload, order).catch(() => 'already' as const)
      if (r === 'ok') released += 1 // reserve returned to sale ('kept' leaves stock as is)
      if (r === 'ok' || r === 'kept') {
        expired += 1
        // Р83: for an order already in KeyCRM the manager is told the reserve is
        // kept (Telegram is not wired yet — the manager email carries it).
        await sendOrderPaymentNotification({
          to: notifyTo,
          number: order.number,
          total,
          paid: false,
          reserveKept: r === 'kept',
        }).catch(() => {})
      }
      continue
    }

    const checks = Number(p.monopayStatusChecks ?? 0)
    if (!isSafetyCheckDue({ now, createdAt, validUntil, checks })) continue

    // One safety status read. The attempt counts toward the cap regardless of the
    // outcome, so the schedule advances to the next window and we stay ≤ 3 calls.
    checked += 1
    let patch: Record<string, unknown> = {
      monopayStatusChecks: checks + 1,
      monopayLastCheckAt: new Date(now).toISOString(),
    }
    let becamePaid = false
    try {
      const st = await getInvoiceStatus(String(p.monopayInvoiceId))
      const decision = applyMonopayEvent(p, { status: st.status, modifiedDate: st.modifiedDate })
      if (decision.apply) {
        patch = { ...patch, ...decision.patch }
        becamePaid = decision.becamePaid
      }
    } catch (err) {
      if (err instanceof MonopayRateLimitedError) {
        log('monopay', 'warn', `safety check ${order.number} skipped — 429 cooldown`)
      } else {
        log('monopay', 'warn', `safety check ${order.number} failed: ${String(err)}`)
      }
    }
    await payload
      .update({
        collection: 'orders',
        id: order.id,
        overrideAccess: true,
        data: { payment: { ...p, ...patch } },
      })
      .catch(() => {})
    if (becamePaid) {
      await sendOrderPaymentNotification({
        to: notifyTo,
        number: order.number,
        total,
        paid: true,
      }).catch(() => {})
    }
  }

  // One cache drop per run, only when stock actually changed.
  if (released) await revalidate(stockTags([])).catch(() => {})

  log(
    'monopay',
    'info',
    `reconcile: ${orders.length} open, ${checked} status checks, ${expired} expired`,
  )
  return { open: orders.length, checked, expired }
}
