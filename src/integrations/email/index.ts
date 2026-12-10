/**
 * Transactional email (DEV_CONTEXT §6, prompt §В + owner 30.11). Buyer order
 * confirmation and the manager new-order notification, both in Ukrainian
 * (DEV_CONTEXT §5 — mail is uk), through one transport. With no provider the
 * message is written to the log and the order still succeeds (never throws).
 * Live transport is Resend over HTTP (no extra dependency; `RESEND_API_KEY` +
 * `EMAIL_FROM`); SMTP via nodemailer can be added on owner approval of the
 * dependency. Server-side only.
 */
import { type FetchLike, IntegrationError, log, requestJson } from '@/integrations/http'

export type OrderEmailLine = { name: string; sku: string; qty: number; price: number }
export type OrderEmailData = {
  number: string
  customerName: string
  email: string
  total: number
  items: OrderEmailLine[]
  deliveryLabel: string
  /** Destination city for Nova Poshta / Delivery (empty for pickup). */
  city?: string
  /** Branch / warehouse («Відділення») for Nova Poshta / Delivery. */
  warehouse?: string
  paymentLabel: string
  /** Pickup point address (self-pickup only). */
  pickupAddress?: string
}

/** Manager new-order notification (owner 30.11). */
export type OrderNotifyData = {
  /** Recipient — settings.notifyEmail; empty → log only. */
  to: string
  number: string
  total: number
  items: OrderEmailLine[]
  customer: { name: string; phone: string; email?: string }
  deliveryLabel: string
  deliveryDetails?: string
  paymentLabel: string
  utm?: Record<string, string>
  adminUrl?: string
}

export type SendResult = { delivered: boolean; transport: 'resend' | 'log' }

/** What the log shows instead of personal data (name, phone, buyer email). */
const HIDDEN = '[приховано]'

const uah = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`
const itemLines = (items: OrderEmailLine[]) =>
  items.map(
    (it) =>
      `• ${it.name} (арт. ${it.sku})${it.qty > 1 ? ` × ${it.qty}` : ''} — ${uah(it.price * it.qty)}`,
  )

/**
 * Why a send failed, safe for the log: the HTTP status and the provider's error
 * code (Resend `name`, e.g. `validation_error`) — never the response text, which
 * may quote the recipient's or sender's address (deploy findings 06.12).
 */
export function sendFailureReason(err: unknown): string {
  if (err instanceof IntegrationError && err.status) {
    const code = /"name"\s*:\s*"([a-z_]{1,40})"/.exec(err.message)?.[1]
    return code ? `HTTP ${err.status} ${code}` : `HTTP ${err.status}`
  }
  if (err instanceof IntegrationError) {
    const cause = err.cause
    if (cause instanceof IntegrationError && cause.status) return `HTTP ${cause.status}`
    if (cause instanceof Error && cause.name === 'AbortError') return 'timeout'
    return 'network error'
  }
  return 'unexpected error'
}

export function isConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM
}

/** One transport for both mails: Resend if configured, otherwise the log. Never throws. */
async function deliver(
  msg: {
    to: string
    subject: string
    text: string
    tag: string
    /** What the log fallback prints instead of `text` (no name/phone/email in logs). */
    logText?: string
    /** Recipient as logged — the buyer's address is personal data (`[приховано]`). */
    logTo?: string
  },
  fetchImpl?: FetchLike,
): Promise<SendResult> {
  if (!msg.to) {
    log('email', 'info', `${msg.tag} (no recipient) — logged`)
    return { delivered: false, transport: 'log' }
  }
  const configured = isConfigured()
  if (configured) {
    try {
      await requestJson('email', 'https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
        body: { from: process.env.EMAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text },
        fetchImpl,
      })
      log('email', 'info', `${msg.tag} sent to ${msg.logTo ?? msg.to}`)
      return { delivered: true, transport: 'resend' }
    } catch (err) {
      log('email', 'error', `${msg.tag} send failed: ${sendFailureReason(err)}`)
    }
  }
  // The label names the real reason: no provider configured, or the provider
  // is set but the send failed (the error line above carries the status).
  const reason = configured ? 'send failed, letter logged' : 'no provider'
  log('email', 'info', `${msg.tag} (${reason}):\n${msg.logText ?? msg.text}`)
  return { delivered: false, transport: 'log' }
}

function buildText(d: OrderEmailData): string {
  return [
    `Дякуємо за замовлення №${d.number}!`,
    '',
    'Склад замовлення:',
    ...itemLines(d.items),
    '',
    `Разом: ${uah(d.total)}`,
    `Доставка: ${d.deliveryLabel}`,
    d.city ? `Місто: ${d.city}` : '',
    d.warehouse ? `Відділення: ${d.warehouse}` : '',
    d.pickupAddress ? `Пункт видачі: ${d.pickupAddress}` : '',
    `Оплата: ${d.paymentLabel}`,
    '',
    'Ми зателефонуємо для підтвердження. Кожна деталь — в одному екземплярі й уже відкладена для вас.',
    '',
    'DLSAuto',
  ]
    .filter(Boolean)
    .join('\n')
}

function buildSubject(d: OrderEmailData): string {
  return `DLSAuto — замовлення №${d.number} прийнято`
}

export async function sendOrderConfirmation(
  d: OrderEmailData,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<SendResult> {
  // The letter itself carries no name, phone or email; only the recipient
  // (the buyer's address) is hidden in the log.
  return deliver(
    {
      to: d.email,
      logTo: HIDDEN,
      subject: buildSubject(d),
      text: buildText(d),
      tag: `order ${d.number}`,
    },
    opts.fetchImpl,
  )
}

function buildNotifyText(d: OrderNotifyData, redact = false): string {
  const utm =
    d.utm && Object.keys(d.utm).length
      ? Object.entries(d.utm)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')
      : '—'
  return [
    `Нове замовлення №${d.number}`,
    '',
    'Склад:',
    ...itemLines(d.items),
    `Разом: ${uah(d.total)}`,
    '',
    redact
      ? `Клієнт: ${HIDDEN}`
      : `Клієнт: ${d.customer.name}, ${d.customer.phone}${d.customer.email ? `, ${d.customer.email}` : ''}`,
    `Доставка: ${d.deliveryLabel}${d.deliveryDetails ? ` — ${d.deliveryDetails}` : ''}`,
    `Оплата: ${d.paymentLabel}`,
    `UTM: ${utm}`,
    d.adminUrl ? `Замовлення в адмінці: ${d.adminUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export async function sendOrderNotification(
  d: OrderNotifyData,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<SendResult> {
  return deliver(
    {
      to: d.to,
      subject: `DLSAuto — нове замовлення №${d.number}`,
      text: buildNotifyText(d),
      // Log fallback (no provider / send failure): the same letter, the
      // customer's name, phone and email hidden; number and total stay.
      logText: buildNotifyText(d, true),
      tag: `order ${d.number} notify`,
    },
    opts.fetchImpl,
  )
}

/**
 * Manager payment notification (STAGE_MONOPAY). Sent once when a monoPay webhook
 * marks an order paid («письмо менеджеру это показывает»), or — with `paid:false`
 * — when the invoice expires and the reserve is released (status «не оплачено»).
 */
export type OrderPaymentNotifyData = {
  to: string
  number: string
  total: number
  paid: boolean
  /** Expired, but the order is already in KeyCRM — the reserve stays (Р83). */
  reserveKept?: boolean
}

export async function sendOrderPaymentNotification(
  d: OrderPaymentNotifyData,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<SendResult> {
  const subject = d.paid
    ? `DLSAuto — замовлення №${d.number} оплачено`
    : `DLSAuto — замовлення №${d.number} не оплачено (термін минув)`
  const text = d.paid
    ? `Замовлення №${d.number} оплачено онлайн. Сума: ${uah(d.total)}.`
    : [
        `Замовлення №${d.number} — термін дії рахунку минув, оплату не отримано.`,
        d.reserveKept
          ? `Сума: ${uah(d.total)}. Замовлення вже в KeyCRM — резерв НЕ знято, рішення в KeyCRM.`
          : `Сума: ${uah(d.total)}. Резерв деталей знято, товар повернено в продаж.`,
        'Звʼяжіться з покупцем за потреби.',
      ].join('\n')
  return deliver({ to: d.to, subject, text, tag: `order ${d.number} payment` }, opts.fetchImpl)
}

/**
 * Manager notification about a new lead (STAGE_LEADS §2): type, name, phone,
 * message, product with link and article, page, UTM in one line, admin link —
 * in Ukrainian. The log fallback (no recipient / no provider / send failure)
 * prints the same letter with the name and phone hidden: logs carry no personal
 * data. Never throws.
 */
export type LeadNotifyData = {
  /** Recipient — settings.notifyEmail; empty → log only. */
  to: string
  id: number | string
  typeLabel: string
  name?: string
  phone: string
  message?: string
  product?: { name: string; sku: string; url: string }
  /** Absolute URL of the page the form was sent from. */
  pageUrl?: string
  utm?: Record<string, string>
  /** Photos attached to the lead — the count only, files stay in the admin. */
  photoCount?: number
  adminUrl?: string
}

function buildLeadText(d: LeadNotifyData, redact = false): string {
  const utm =
    d.utm && Object.keys(d.utm).length
      ? Object.entries(d.utm)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')
      : '—'
  return [
    `Нова заявка: ${d.typeLabel}`,
    '',
    `Імʼя: ${d.name ? (redact ? HIDDEN : d.name) : '—'}`,
    `Телефон: ${redact ? HIDDEN : d.phone}`,
    d.message ? `Повідомлення:\n${d.message}` : '',
    d.product ? `Товар: ${d.product.name} (арт. ${d.product.sku}) — ${d.product.url}` : '',
    d.pageUrl ? `Сторінка: ${d.pageUrl}` : '',
    `UTM: ${utm}`,
    d.photoCount ? `Фото: ${d.photoCount} — дивіться в заявці в адмінці` : '',
    d.adminUrl ? `Заявка в адмінці: ${d.adminUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export async function sendLeadNotification(
  d: LeadNotifyData,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<SendResult> {
  return deliver(
    {
      to: d.to,
      subject: `DLSAuto — нова заявка: ${d.typeLabel}`,
      text: buildLeadText(d),
      logText: buildLeadText(d, true),
      tag: `lead ${d.id} notify`,
    },
    opts.fetchImpl,
  )
}

/** A review from the site, waiting for moderation (STAGE_FORMS_24B). */
export type ReviewNotifyData = {
  /** Recipient — settings.notifyEmail; empty → log only. */
  to: string
  id: number | string
  author: string
  rating: number
  text: string
  phone?: string
  product?: { name: string; sku: string; url: string }
  pageUrl?: string
  adminUrl: string
}

function buildReviewText(d: ReviewNotifyData, redact = false): string {
  return [
    'Новий відгук на модерації (не опубліковано)',
    '',
    `Імʼя: ${redact ? HIDDEN : d.author}`,
    `Оцінка: ${d.rating} з 5`,
    d.phone ? `Телефон (не публікується): ${redact ? HIDDEN : d.phone}` : '',
    `Текст:\n${redact ? HIDDEN : d.text}`,
    d.product ? `Товар: ${d.product.name} (арт. ${d.product.sku}) — ${d.product.url}` : '',
    d.pageUrl ? `Сторінка: ${d.pageUrl}` : '',
    `Відгук в адмінці (поставте «Опубліковано», щоб показати): ${d.adminUrl}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export async function sendReviewNotification(
  d: ReviewNotifyData,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<SendResult> {
  return deliver(
    {
      to: d.to,
      subject: `DLSAuto — новий відгук (${d.rating}/5) на модерації`,
      text: buildReviewText(d),
      logText: buildReviewText(d, true),
      tag: `review ${d.id} notify`,
    },
    opts.fetchImpl,
  )
}

export const __test = { buildText, buildSubject, buildNotifyText, buildLeadText, buildReviewText }
