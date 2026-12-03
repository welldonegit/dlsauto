/**
 * KeyCRM webhook helpers (stage 6 §5). KeyCRM signs nothing (KEYCRM_PLAN §2.4–2.5),
 * so the shared secret is the only proof: in the URL path for the stock webhook
 * (no custom headers there) and in `X-DLS-Webhook-Secret` for the order-status
 * trigger. Compared in constant time; a wrong or unset secret → the route answers
 * 404 (indistinguishable from a missing route).
 */
import { createHash, timingSafeEqual } from 'node:crypto'

import { isPaidStatus, statusFromGroup } from './order-map'

export const ORDER_SECRET_HEADER = 'x-dls-webhook-secret'

export function secretMatches(given: string | null | undefined, expected: string): boolean {
  if (!expected || !given) return false
  // Hash both to a fixed length so timingSafeEqual never throws on a length gap.
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

/** Standard body of the «Відправити HTTP запит» automation (KEYCRM_PLAN §2.5). */
export type OrderWebhook = {
  event?: string
  context?: {
    id?: number
    source_uuid?: string | null
    status_id?: number | null
    status_group_id?: number | null
    payment_status?: string | null
    status_changed_at?: string | null
  }
}

export function parseOrderWebhook(
  body: unknown,
): (OrderWebhook['context'] & { event: string }) | null {
  if (!body || typeof body !== 'object') return null
  const b = body as OrderWebhook
  const c = b.context
  if (!c || typeof c !== 'object') return null
  if (c.id == null && !c.source_uuid) return null
  return { event: String(b.event ?? ''), ...c }
}

/** KeyCRM dates: `Y-m-d H:i:s` (treated as UTC) or ISO. NaN when absent/bad. */
export function parseKeycrmDate(v: string | null | undefined): number {
  if (!v) return NaN
  const s = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(v.trim())
    ? `${v.trim().replace(' ', 'T')}Z`
    : v
  return Date.parse(s)
}

export type OrderState = {
  status?: string | null
  keycrmId?: string | null
  keycrmStatusId?: number | null
  keycrmStatusChangedAt?: string | null
  paid?: boolean | null
}

export type OrderPatch = {
  status?: string
  keycrmId?: string
  keycrmStatusId?: number
  keycrmStatusChangedAt?: string
  paid?: true
}

/**
 * What a status/payment webhook changes on our order (§3.2, Р87). Stock is never
 * touched here — only the stock webhook/reconcile writes it (Р19). Returns
 * `null` when there is nothing to apply (duplicate or stale retry).
 *  - status: by status GROUP; a retry whose `status_changed_at` is not newer than
 *    the one applied is ignored (KeyCRM retries send the first-send snapshot);
 *  - payment: paid/overpaid → paid; never downgraded (monoPay may have paid it);
 *  - keycrmId: filled if the webhook beat the create-order response.
 */
export function decideOrderPatch(
  current: OrderState,
  ctx: NonNullable<ReturnType<typeof parseOrderWebhook>>,
): OrderPatch | null {
  const patch: OrderPatch = {}

  if (ctx.id != null && !current.keycrmId) patch.keycrmId = String(ctx.id)

  const newStatus = statusFromGroup(ctx.status_group_id)
  if (newStatus && ctx.status_id != null) {
    const incoming = parseKeycrmDate(ctx.status_changed_at)
    const applied = current.keycrmStatusChangedAt ? Date.parse(current.keycrmStatusChangedAt) : NaN
    const stale = Number.isFinite(incoming) && Number.isFinite(applied) && incoming <= applied
    const sameNoTime = !Number.isFinite(incoming) && current.keycrmStatusId === ctx.status_id
    if (!stale && !sameNoTime) {
      if (current.status !== newStatus) patch.status = newStatus
      if (current.keycrmStatusId !== ctx.status_id) patch.keycrmStatusId = ctx.status_id
      if (Number.isFinite(incoming)) {
        patch.keycrmStatusChangedAt = new Date(incoming).toISOString()
      }
    }
  }

  if (isPaidStatus(ctx.payment_status) && !current.paid) patch.paid = true

  return Object.keys(patch).length ? patch : null
}
