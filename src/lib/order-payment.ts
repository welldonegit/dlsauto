import {
  createInvoice as realCreateInvoice,
  isConfigured,
  isPaidStatus,
  type MonopayStatus,
  type PubKeyStore,
  shouldApplyWebhook,
} from '@/integrations/monopay'
import { log } from '@/integrations/http'
import type { Locale } from '@/i18n/config'
import { getSiteUrl } from '@/lib/env'
import type { getPayloadClient } from '@/lib/payload'

/**
 * monoPay invoice for an order (STAGE_MONOPAY §1). ONE invoice per order, created
 * server-side after the order is placed and ONLY for full card payment. The URL
 * and validity are stored on the order, so a repeat click / reload / back returns
 * the same link until it expires or is paid — `ensureInvoiceForOrder` never calls
 * monobank twice for an order that already has an invoice.
 *
 * If the token is absent, or invoice creation fails (429 / network / API), the
 * order still stands and the buyer sees «менеджер надішле посилання» — no retry
 * storm against monobank (§6).
 */

type PayloadClient = Awaited<ReturnType<typeof getPayloadClient>>

export type EnsureInvoiceResult =
  | { status: 'created' | 'existing'; pageUrl: string }
  /** Not a full-card order, or no token — no invoice is expected. */
  | { status: 'skipped' }
  /** Creation failed/limited — order stands, manager sends the link. */
  | { status: 'unavailable' }

export type EnsureInvoiceArgs = {
  payload: PayloadClient
  orderId: string | number
  number: string
  /** Full amount to charge, UAH. */
  amount: number
  locale: Locale
  /** Invoice validity, hours (settings.payment.invoiceValidityHours, default 3). */
  validityHours: number
  /** The order's existing payment group — merged so no subfield is wiped. */
  paymentBase: Record<string, unknown>
  existingInvoiceId?: string | null
  existingPageUrl?: string | null
  /** Injectable for tests. */
  deps?: { createInvoice?: typeof realCreateInvoice; now?: () => number }
}

export async function ensureInvoiceForOrder(args: EnsureInvoiceArgs): Promise<EnsureInvoiceResult> {
  if (!isConfigured()) return { status: 'skipped' }
  // Already has an invoice — reuse the same link (never a second create, §1).
  if (args.existingInvoiceId && args.existingPageUrl) {
    return { status: 'existing', pageUrl: args.existingPageUrl }
  }

  const create = args.deps?.createInvoice ?? realCreateInvoice
  const now = args.deps?.now ?? Date.now
  const prefix = args.locale === 'uk' ? '' : '/ru'
  const site = getSiteUrl()

  try {
    const res = await create({
      amount: args.amount,
      reference: args.number,
      destination: `Замовлення ${args.number}`,
      redirectUrl: `${site}${prefix}/order/${args.number}`,
      webHookUrl: `${site}/api/webhooks/monopay`,
      validity: Math.round(args.validityHours * 3600),
    })
    const validUntil = new Date(now() + args.validityHours * 3600_000).toISOString()
    await args.payload.update({
      collection: 'orders',
      id: args.orderId,
      overrideAccess: true,
      data: {
        payment: {
          ...args.paymentBase,
          monopayInvoiceId: res.invoiceId,
          monopayPageUrl: res.pageUrl,
          monopayValidUntil: validUntil,
          monopayStatus: 'created',
        },
      },
    })
    return { status: 'created', pageUrl: res.pageUrl }
  } catch (err) {
    // 429 / network / API error — order stands, manager sends the link (§6).
    log('monopay', 'warn', `invoice create failed for ${args.number}: ${String(err)} — fallback`)
    return { status: 'unavailable' }
  }
}

/**
 * Signing-key store backed by settings (STAGE_MONOPAY §5): the key lives in the
 * hidden settings fields; `setKey` writes them without resetting the page cache
 * (the settings revalidate hook ignores a pubkey-only diff). Falls back to the
 * `MONOPAY_WEBHOOK_PUBKEY` env seed when settings have no key yet.
 */
export function monopayPubKeyStore(payload: PayloadClient): PubKeyStore {
  return {
    getKey: async () => {
      const s = (await payload
        .findGlobal({ slug: 'settings', depth: 0, overrideAccess: true })
        .catch(() => null)) as {
        monopayWebhookPubKey?: string | null
        monopayPubKeyFetchedAt?: string | null
      } | null
      return {
        key: s?.monopayWebhookPubKey || process.env.MONOPAY_WEBHOOK_PUBKEY || null,
        fetchedAt: s?.monopayPubKeyFetchedAt ?? null,
      }
    },
    setKey: async (keyBase64, fetchedAtIso) => {
      await payload.updateGlobal({
        slug: 'settings',
        overrideAccess: true,
        data: { monopayWebhookPubKey: keyBase64, monopayPubKeyFetchedAt: fetchedAtIso },
      })
    },
  }
}

export type MonopayEvent = { status: MonopayStatus; modifiedDate?: string | null }
export type MonopayApply =
  | { apply: false }
  | {
      apply: true
      patch: { paid: boolean; monopayStatus: MonopayStatus; monopayModifiedDate: string | null }
      becamePaid: boolean
    }

/**
 * Decide how a webhook (or a safety status read) changes an order (STAGE_MONOPAY §2).
 * Pure, so the duplicate / out-of-order cases are unit-tested without a DB. An event
 * is applied only if its `modifiedDate` is strictly newer than the one on record —
 * duplicates and reordered earlier events are ignored, a later refund/cancel after
 * «success» still wins. `becamePaid` is true only on the success transition (used to
 * notify the manager once).
 */
export function applyMonopayEvent(
  current: { paid?: boolean | null; monopayModifiedDate?: string | null },
  event: MonopayEvent,
): MonopayApply {
  if (!shouldApplyWebhook(event.modifiedDate, current.monopayModifiedDate)) return { apply: false }
  const paid = isPaidStatus(event.status)
  return {
    apply: true,
    patch: { paid, monopayStatus: event.status, monopayModifiedDate: event.modifiedDate ?? null },
    becamePaid: paid && !current.paid,
  }
}

export type OrderPaymentState = {
  exists: boolean
  type?: string | null
  paid: boolean
  /** Live (not expired, not paid) invoice page to resume payment. */
  payUrl?: string | null
  expired: boolean
}

/**
 * Payment state of an order by number — for the post-payment order page (§3: the
 * page talks ONLY to our server, never monobank). Uncached (status changes on the
 * webhook); reveals only the payment line, no personal data, as the number is a
 * guessable reference.
 */
export async function getOrderPaymentState(
  payload: PayloadClient,
  number: string,
  now: number = Date.now(),
): Promise<OrderPaymentState> {
  const res = await payload
    .find({ collection: 'orders', where: { number: { equals: number } }, limit: 1, depth: 0 })
    .catch(() => null)
  const order = res?.docs?.[0]
  if (!order) return { exists: false, paid: false, expired: false }
  const p = order.payment ?? {}
  const validUntil = p.monopayValidUntil ? Date.parse(p.monopayValidUntil) : NaN
  const expired = !p.paid && Number.isFinite(validUntil) && validUntil < now
  const payUrl = !p.paid && !expired ? (p.monopayPageUrl ?? null) : null
  return { exists: true, type: p.type, paid: !!p.paid, payUrl, expired }
}
