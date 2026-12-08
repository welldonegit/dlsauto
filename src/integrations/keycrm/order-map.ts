/**
 * Site order → KeyCRM `POST /order` body (KEYCRM_PLAN §3.1–3.3, Р81). Pure: the
 * caller loads the order with its products and passes the context. Lines go by
 * `sku` only (the API has no offer_id on create); `source_uuid` = our order
 * number — the idempotency key (a repeat is refused by KeyCRM). Empty values are
 * left out. The status is never sent: a new order is always «Новий».
 */
import type { CreateOrderBody, OrderPayment } from './api'
import { DELIVERY_SERVICE_NOVA_POSHTA, PAYMENT_METHOD } from './config'

export type SitePayment = 'card' | 'cod' | 'account' | 'prepayment'
export type SiteDelivery = 'np' | 'delivery' | 'pickup'

export type OrderForSync = {
  id: number | string
  number: string
  createdAt: string
  customer?: { name?: string | null; phone?: string | null; email?: string | null } | null
  items: {
    sku: string
    name?: string | null
    price: number
    qty: number
    picture?: string | null
  }[]
  delivery?: {
    type?: SiteDelivery | null
    /** City text (np/delivery). */
    address?: string | null
    /** Branch / locker / door text. */
    warehouse?: string | null
    warehouseRef?: string | null
    /** Pickup point name (resolved by the caller). */
    pointName?: string | null
  } | null
  payment?: { type?: string | null; paid?: boolean | null; prepaymentAmount?: number | null } | null
  totals?: { total?: number | null } | null
  utm?: Partial<Record<'source' | 'medium' | 'campaign' | 'content' | 'term', string | null>> | null
  comment?: string | null
}

export type MapContext = {
  sourceId: number
  /** Site origin for the admin link in the manager comment. */
  siteUrl: string
}

export const PAYMENT_LABEL: Record<SitePayment, string> = {
  card: 'Карткою онлайн',
  cod: 'При отриманні',
  account: 'На рахунок',
  prepayment: 'Передплата на рахунок',
}

const clean = (v: string | null | undefined): string | undefined => {
  const t = (v ?? '').trim()
  return t ? t : undefined
}

const KYIV_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/**
 * `ordered_at` for KeyCRM: `Y-m-d H:i:s` in Kyiv local time (EET/EEST, DST
 * included). The API doc says UTC for POST, but KeyCRM stores `ordered_at` as
 * the account's wall-clock time: a UTC value showed 2 h early in the cabinet
 * (DLS-100001, 08.12), while times KeyCRM sets itself were right.
 */
export function keycrmDateTime(iso: string): string | undefined {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return undefined
  const p: Record<string, string> = {}
  for (const { type, value } of KYIV_PARTS.formatToParts(d)) p[type] = value
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`
}

/** Р81: cod → 6, account → 7, card → 2, prepayment → 7 (prepay) + 6 (rest). */
export function mapPayments(
  type: string | null | undefined,
  total: number,
  paid: boolean,
  prepaymentAmount?: number | null,
): OrderPayment[] {
  const status: OrderPayment['status'] = paid ? 'paid' : 'not_paid'
  switch (type as SitePayment) {
    case 'cod':
      return [{ payment_method_id: PAYMENT_METHOD.cashOnDelivery, amount: total, status }]
    case 'account':
      return [{ payment_method_id: PAYMENT_METHOD.bankAccount, amount: total, status }]
    case 'card':
      return [{ payment_method_id: PAYMENT_METHOD.creditCard, amount: total, status }]
    case 'prepayment': {
      const pre = Math.round(Number(prepaymentAmount) || 0)
      if (pre <= 0 || pre >= total) {
        return [{ payment_method_id: PAYMENT_METHOD.bankAccount, amount: total, status }]
      }
      return [
        {
          payment_method_id: PAYMENT_METHOD.bankAccount,
          amount: pre,
          status,
          description: 'Передплата',
        },
        {
          payment_method_id: PAYMENT_METHOD.cashOnDelivery,
          amount: total - pre,
          status: 'not_paid',
          description: 'Залишок при отриманні',
        },
      ]
    }
    default:
      return []
  }
}

export function mapShipping(d: OrderForSync['delivery']): CreateOrderBody['shipping'] | undefined {
  if (!d?.type) return undefined
  const city = clean(d.address)
  const point = clean(d.warehouse)
  if (d.type === 'np') {
    const ref = clean(d.warehouseRef)
    return {
      delivery_service_id: DELIVERY_SERVICE_NOVA_POSHTA,
      ...(ref ? { warehouse_ref: ref } : {}),
      ...(city ? { shipping_address_city: city } : {}),
      ...(point ? { shipping_receive_point: point } : {}),
    }
  }
  if (d.type === 'delivery') {
    // No Delivery service in the account — carrier name + text address.
    return {
      shipping_service: 'Delivery',
      ...(city ? { shipping_address_city: city } : {}),
      ...(point ? { shipping_receive_point: point } : {}),
    }
  }
  const name = clean(d.pointName)
  return { shipping_service: 'Самовивіз', ...(name ? { shipping_receive_point: name } : {}) }
}

export function mapOrder(order: OrderForSync, ctx: MapContext): CreateOrderBody {
  const total = Number(order.totals?.total) || order.items.reduce((s, i) => s + i.price * i.qty, 0)
  const payType = order.payment?.type ?? ''
  const label = PAYMENT_LABEL[payType as SitePayment]

  const marketing: NonNullable<CreateOrderBody['marketing']> = {}
  for (const k of ['source', 'medium', 'campaign', 'term', 'content'] as const) {
    const v = clean(order.utm?.[k])
    if (v) marketing[`utm_${k}`] = v
  }

  const payments = mapPayments(
    payType,
    total,
    Boolean(order.payment?.paid),
    order.payment?.prepaymentAmount,
  )
  const shipping = mapShipping(order.delivery)
  const comment = clean(order.comment)
  const orderedAt = keycrmDateTime(order.createdAt)

  const buyer: CreateOrderBody['buyer'] = {}
  const name = clean(order.customer?.name)
  const phone = clean(order.customer?.phone)
  const email = clean(order.customer?.email)
  if (name) buyer.full_name = name
  if (phone) buyer.phone = phone
  if (email) buyer.email = email

  return {
    source_id: ctx.sourceId,
    source_uuid: order.number,
    ...(orderedAt ? { ordered_at: orderedAt } : {}),
    buyer,
    products: order.items.map((i) => ({
      sku: i.sku,
      price: i.price,
      quantity: i.qty,
      ...(clean(i.name) ? { name: clean(i.name) } : {}),
      ...(clean(i.picture) ? { picture: clean(i.picture) } : {}),
    })),
    ...(payments.length ? { payments } : {}),
    ...(shipping ? { shipping } : {}),
    ...(Object.keys(marketing).length ? { marketing } : {}),
    ...(comment ? { buyer_comment: comment } : {}),
    manager_comment: [
      label ? `Оплата: ${label}` : null,
      `Замовлення на сайті: ${ctx.siteUrl}/admin/collections/orders/${order.id}`,
    ]
      .filter(Boolean)
      .join('. '),
  }
}

// ---------------------------------------------------------------- statuses

/**
 * KeyCRM status group → our `orders.status` text (KEYCRM_PLAN §3.2). By GROUP,
 * so a status the client adds inside a group maps without code changes.
 */
export const STATUS_BY_GROUP: Record<number, string> = {
  1: 'нове',
  2: 'в обробці',
  3: 'в обробці',
  4: 'відправлено',
  5: 'виконано',
  6: 'скасовано',
}

export function statusFromGroup(groupId: number | null | undefined): string | null {
  return groupId != null ? (STATUS_BY_GROUP[groupId] ?? null) : null
}

/** paid / overpaid → paid. Never downgrades (a card paid via monoPay stays paid). */
export function isPaidStatus(s: string | null | undefined): boolean {
  return s === 'paid' || s === 'overpaid'
}
