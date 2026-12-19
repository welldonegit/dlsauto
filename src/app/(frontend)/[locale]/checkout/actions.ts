'use server'

import type { Pool } from 'pg'

import { revalidateTag } from 'next/cache'
import { cookies, headers } from 'next/headers'

import { sendOrderConfirmation, sendOrderNotification } from '@/integrations/email'
import { orderMessage } from '@/integrations/telegram'
import type { Locale } from '@/i18n/config'
import { cartLines } from '@/lib/cart-data'
import { resolveClientIp } from '@/lib/client-ip'
import { TAG, getSettings } from '@/lib/data'
import { getSiteUrl } from '@/lib/env'
import { applyStockRows } from '@/integrations/keycrm'
import { isConfigured as monopayConfigured } from '@/integrations/monopay'
import { deliveryFieldErrors, type DeliveryField, type DeliveryKind } from '@/lib/checkout-delivery'
import { checkKeycrmAvailability } from '@/lib/keycrm/checkout-check'
import { pgStockStore } from '@/lib/keycrm/db'
import { ensureInvoiceForOrder } from '@/lib/order-payment'
import { getPayloadClient } from '@/lib/payload'
import { paymentConfig, paymentMethods, prepaymentOffer } from '@/lib/rules/bulky'
import { checkRateLimit } from '@/lib/rate-limit'
import { reserveLines, restoreLines } from '@/lib/reserve'
import { enqueueTelegram } from '@/lib/telegram/outbox'

/**
 * Place an order (prompt §В). Atomically reserves the parts in the DB so two
 * buyers can never take the last one (Р28): a single transaction decrements
 * `quantity` (and bumps `in_reserve`) only `WHERE quantity >= qty` — if any row
 * is already gone the whole transaction rolls back and the order is not created
 * («Цю деталь щойно забрали»). Prices are snapshotted from the server, not the
 * client. With KeyCRM on (stage 6, Р85) the reserved skus are then checked in
 * KeyCRM (one GET, 3 s): a definite «gone there» releases the reserve and answers
 * «щойно забрали»; any KeyCRM failure lets the order through. The order is saved
 * locally with `syncStatus: 'pending'`; the worker sends it to KeyCRM. Reserved parts immediately stop being buyable on the site
 * (products tag revalidated). First-touch UTM is read from the cookie; the buyer
 * confirmation email is sent (log fallback). A repeated submit with the same
 * idempotency key returns the first order instead of creating a second.
 */

export type PlaceOrderItem = { sku: string; qty: number }
export type PlaceOrderInput = {
  items: PlaceOrderItem[]
  customer: { name: string; phone: string; email?: string }
  delivery: {
    type: 'np' | 'delivery' | 'pickup'
    /** Nova Poshta sub-type (branch / locker / door); decides whether a point ref is required. */
    kind?: DeliveryKind
    city?: string
    cityRef?: string
    branch?: string
    /** Carrier ref of the picked branch (autocomplete), → KeyCRM warehouse_ref. */
    branchRef?: string
    pointId?: number
  }
  payment: 'card' | 'cod' | 'account' | 'prepayment'
  comment?: string
  /** Generated once per checkout mount — guards against double submit (§В). */
  idempotencyKey?: string
  locale: Locale
}

const DELIVERY_LABEL: Record<PlaceOrderInput['delivery']['type'], string> = {
  np: 'Нова пошта',
  delivery: 'Delivery',
  pickup: 'Самовивіз',
}
const PAYMENT_LABEL: Record<PlaceOrderInput['payment'], string> = {
  card: 'Карткою онлайн',
  cod: 'При отриманні',
  account: 'На рахунок',
  prepayment: 'Передплата на рахунок',
}

/** First-touch UTM from the cookie (set client-side, 30 days). */
async function readUtm(): Promise<Record<string, string> | undefined> {
  try {
    const raw = (await cookies()).get('dls_utm')?.value
    if (!raw) return undefined
    const u = JSON.parse(decodeURIComponent(raw)) as Record<string, string>
    const out: Record<string, string> = {}
    for (const k of ['source', 'medium', 'campaign', 'content', 'term']) {
      if (u[k]) out[k] = String(u[k]).slice(0, 200)
    }
    return Object.keys(out).length ? out : undefined
  } catch {
    return undefined
  }
}

export type PlaceOrderResult =
  | { ok: true; number: string; payUrl?: string }
  | { ok: false; error: 'sold'; soldSkus: string[] }
  | { ok: false; error: 'invalid'; fields?: (DeliveryField | 'payment')[] }
  | { ok: false; error: 'empty' | 'server' | 'rate_limited' }

/** Max orders per client address in the window (STAGE_MONOPAY §8). */
const ORDER_RATE_LIMIT = Number(process.env.ORDER_RATELIMIT_MAX) || 5
const ORDER_RATE_WINDOW_MS = Number(process.env.ORDER_RATELIMIT_WINDOW_MS) || 10 * 60_000

/**
 * Real visitor IP for the per-IP order rate limit. Trusts a forwarded header
 * only when a trusted edge is configured (CLIENT_IP_HEADER) — otherwise a client
 * could spoof X-Forwarded-For to dodge the limit (deploy prep §3).
 */
async function clientIp(): Promise<string> {
  return resolveClientIp(await headers())
}

function pool(payload: Awaited<ReturnType<typeof getPayloadClient>>): Pool {
  // The postgres adapter exposes the node-postgres pool; typed loosely here.
  return (payload.db as unknown as { pool: Pool }).pool
}

/** Atomically reserve all lines in one transaction (delegates to reserveLines). */
async function reserve(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  lines: { sku: string; qty: number }[],
): Promise<string[]> {
  const client = await pool(payload).connect()
  try {
    return await reserveLines(client, lines)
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
  // Required delivery point (owner 10.12): NP branch/locker and Delivery warehouse
  // only with the carrier ref picked from the list; door — the address fields.
  const deliveryFields = deliveryFieldErrors(input.delivery ?? { type: 'np' })
  if (deliveryFields.length) return { ok: false, error: 'invalid', fields: deliveryFields }

  const payload = await getPayloadClient()

  // Idempotency: a repeat submit with the same key returns the first order
  // (double-click / form resubmit must not create a second order, §В).
  if (input.idempotencyKey) {
    const existing = await payload.find({
      collection: 'orders',
      where: { idempotencyKey: { equals: input.idempotencyKey } },
      limit: 1,
      depth: 0,
    })
    const prior = existing.docs[0]
    if (prior?.number && prior.number !== 'pending') {
      // Repeat submit — return the SAME order and its live payment link; never
      // create a second invoice (STAGE_MONOPAY §1).
      const pp = prior.payment ?? {}
      const liveUntil = pp.monopayValidUntil ? Date.parse(pp.monopayValidUntil) : NaN
      const live =
        !pp.paid && pp.monopayPageUrl && (!Number.isFinite(liveUntil) || liveUntil > Date.now())
      return {
        ok: true,
        number: prior.number,
        ...(live ? { payUrl: pp.monopayPageUrl ?? undefined } : {}),
      }
    }
  }

  // Rate-limit order creation per client address (STAGE_MONOPAY §8). Placed after
  // the idempotency early-return so a resubmit of the same order never burns the
  // budget; a genuine burst of new orders from one IP is throttled.
  const ip = await clientIp()
  if (!checkRateLimit(`order:${ip}`, { limit: ORDER_RATE_LIMIT, windowMs: ORDER_RATE_WINDOW_MS })) {
    return { ok: false, error: 'rate_limited' }
  }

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

  // Payment method: only one the checkout offers for this cart — the same
  // `paymentMethods` the UI uses (bulky part → no cash-on-delivery; prepayment
  // only while offered). Checked before the reserve, so a refusal holds nothing.
  const paySettings = await getSettings(input.locale).catch(() => null)
  const hasBulky = toReserve.some((r) => bySku.get(r.sku)?.bulky)
  const offered = paymentMethods(paymentConfig(paySettings?.payment), hasBulky, monopayConfigured())
  if (!(input.payment in offered) || !offered[input.payment]) {
    return { ok: false, error: 'invalid', fields: ['payment'] }
  }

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
  const offerIdBySku = new Map<string, number | null>()
  for (const p of prodRes.docs) {
    idBySku.set(p.sku, p.id)
    offerIdBySku.set(p.sku, p.keycrmOfferId ?? null)
  }

  // KeyCRM availability (Р85), linked parts only. Off / slow / failing → the order goes on.
  const kc = await checkKeycrmAvailability(
    toReserve.map((r) => ({ ...r, offerId: offerIdBySku.get(r.sku) ?? null })),
  )
  if (kc.checked && kc.soldSkus.length) {
    try {
      const client = await pool(payload).connect()
      try {
        await restoreLines(
          client,
          toReserve.map((r) => ({ productId: idBySku.get(r.sku) ?? 0, qty: r.qty })),
        )
      } finally {
        client.release()
      }
      // Take KeyCRM's numbers for these parts so the site shows them as gone.
      await applyStockRows(pgStockStore(pool(payload)), kc.rows)
      revalidateTag(TAG.products, { expire: 0 })
    } catch {
      // best effort — the reserve release is what matters; reconcile fixes the rest
    }
    return { ok: false, error: 'sold', soldSkus: kc.soldSkus }
  }

  // Prepayment amount from settings (bulky parts, §5) — stored for KeyCRM's two
  // payments (Р81). Capped by the total.
  let prepaymentAmount: number | undefined
  if (input.payment === 'prepayment') {
    const amt = prepaymentOffer(paySettings?.payment?.prepayment)
    if (amt !== null) prepaymentAmount = Math.min(amt, subtotal)
  }

  const utm = await readUtm()

  try {
    const created = await payload.create({
      collection: 'orders',
      data: {
        number: 'pending',
        syncStatus: 'pending',
        items: toReserve.map((r) => ({
          product: idBySku.get(r.sku) ?? null,
          price: r.price, // unit price at the moment of purchase
          qty: r.qty,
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
          cityRef:
            input.delivery.type !== 'pickup' ? input.delivery.cityRef || undefined : undefined,
          warehouseRef:
            input.delivery.type !== 'pickup' ? input.delivery.branchRef || undefined : undefined,
        },
        payment: {
          type: input.payment,
          paid: false,
          ...(prepaymentAmount ? { prepaymentAmount } : {}),
        },
        totals: { subtotal, total: subtotal },
        comment: input.comment || undefined,
        ...(utm ? { utm } : {}),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    })
    const number = `DLS-${100000 + Number(created.id)}`
    await payload.update({ collection: 'orders', id: created.id, data: { number } })

    // Reserved parts are no longer buyable — refresh the cached listings now.
    revalidateTag(TAG.products, { expire: 0 })

    const settings = await getSettings(input.locale).catch(() => null)

    // monoPay invoice — ONE per order, created server-side only for full card
    // payment (STAGE_MONOPAY §1). Failure/limit → order stands, manager sends link.
    let payUrl: string | undefined
    if (input.payment === 'card') {
      const validityHours = Number(settings?.payment?.invoiceValidityHours) || 3
      const inv = await ensureInvoiceForOrder({
        payload,
        orderId: created.id,
        number,
        amount: subtotal,
        locale: input.locale,
        validityHours,
        paymentBase: { type: input.payment, paid: false },
      })
      if (inv.status === 'created' || inv.status === 'existing') payUrl = inv.pageUrl
    }

    // Emails (uk). Never block or fail the order (log fallback).
    let pickupAddress: string | undefined
    if (input.delivery.type === 'pickup' && input.delivery.pointId != null) {
      const pt = await payload
        .findByID({ collection: 'pickup-points', id: input.delivery.pointId, depth: 0 })
        .catch(() => null)
      pickupAddress = pt ? [pt.name, pt.address].filter(Boolean).join(', ') : undefined
    }
    const emailItems = toReserve.map((r) => ({
      name: bySku.get(r.sku)?.name ?? r.sku,
      sku: r.sku,
      qty: r.qty,
      price: r.price,
    }))
    const deliveryLabel = DELIVERY_LABEL[input.delivery.type]
    const paymentLabel = PAYMENT_LABEL[input.payment]
    const adminUrl = `${getSiteUrl()}/admin/collections/orders/${created.id}`

    // Telegram: one outbox row, sent by the worker — never waits on Telegram,
    // never fails the order (STAGE_TELEGRAM_NOTIFY_25).
    await enqueueTelegram(payload, {
      kind: 'order',
      refId: created.id,
      text: orderMessage({
        number,
        createdAt: new Date(created.createdAt),
        customer: {
          name: input.customer.name.trim(),
          phone: input.customer.phone,
          email: input.customer.email || undefined,
        },
        delivery: {
          carrier: deliveryLabel,
          kind: input.delivery.type === 'pickup' ? 'pickup' : (input.delivery.kind ?? 'branch'),
          city: input.delivery.type === 'pickup' ? undefined : input.delivery.city || undefined,
          point:
            input.delivery.type === 'pickup' ? pickupAddress : input.delivery.branch || undefined,
        },
        payment: { label: paymentLabel, prepayment: prepaymentAmount },
        comment: input.comment || undefined,
        items: emailItems,
        total: subtotal,
        utm,
        adminUrl,
      }),
    })

    if (input.customer.email) {
      await sendOrderConfirmation({
        number,
        customerName: input.customer.name.trim(),
        email: input.customer.email,
        total: subtotal,
        items: emailItems,
        deliveryLabel,
        city: input.delivery.type === 'pickup' ? undefined : input.delivery.city || undefined,
        warehouse:
          input.delivery.type === 'pickup' ? undefined : input.delivery.branch || undefined,
        paymentLabel,
        pickupAddress,
      }).catch(() => {})
    }

    // Manager notification (owner 30.11) — recipient from settings; empty → log.
    await sendOrderNotification({
      to: settings?.notifyEmail ?? '',
      number,
      total: subtotal,
      items: emailItems,
      customer: {
        name: input.customer.name.trim(),
        phone: input.customer.phone,
        email: input.customer.email || undefined,
      },
      deliveryLabel,
      deliveryDetails:
        input.delivery.type === 'pickup'
          ? pickupAddress
          : [input.delivery.city, input.delivery.branch].filter(Boolean).join(', ') || undefined,
      paymentLabel,
      utm,
      adminUrl,
    }).catch(() => {})

    return { ok: true, number, ...(payUrl ? { payUrl } : {}) }
  } catch {
    return { ok: false, error: 'server' }
  }
}
