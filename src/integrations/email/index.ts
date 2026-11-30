/**
 * Transactional email to the buyer (DEV_CONTEXT §6, prompt §В). Order
 * confirmation is sent in Ukrainian (DEV_CONTEXT §5 — buyer mail is uk). With no
 * provider configured the message is written to the log and the order still
 * succeeds (never throws). Live transport is Resend over HTTP (no extra
 * dependency; `RESEND_API_KEY` + `EMAIL_FROM`); SMTP via nodemailer can be added
 * on owner approval of the dependency (see stage-5 report). Server-side only.
 */
import { type FetchLike, log, requestJson } from '@/integrations/http'

export type OrderEmailLine = { name: string; qty: number; price: number }
export type OrderEmailData = {
  number: string
  customerName: string
  email: string
  total: number
  items: OrderEmailLine[]
  deliveryLabel: string
  paymentLabel: string
  pickupAddress?: string
}

export type SendResult = { delivered: boolean; transport: 'resend' | 'log' }

const uah = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`

export function isConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM
}

function buildText(d: OrderEmailData): string {
  const lines = d.items.map(
    (it) => `• ${it.name}${it.qty > 1 ? ` × ${it.qty}` : ''} — ${uah(it.price * it.qty)}`,
  )
  return [
    `Дякуємо за замовлення №${d.number}!`,
    '',
    'Склад замовлення:',
    ...lines,
    '',
    `Разом: ${uah(d.total)}`,
    `Доставка: ${d.deliveryLabel}`,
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

async function sendViaResend(d: OrderEmailData, fetchImpl?: FetchLike): Promise<void> {
  await requestJson('email', 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    body: {
      from: process.env.EMAIL_FROM,
      to: d.email,
      subject: buildSubject(d),
      text: buildText(d),
    },
    fetchImpl,
  })
}

export async function sendOrderConfirmation(
  d: OrderEmailData,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<SendResult> {
  if (!d.email) return { delivered: false, transport: 'log' }
  if (isConfigured()) {
    try {
      await sendViaResend(d, opts.fetchImpl)
      log('email', 'info', `order ${d.number} confirmation sent to ${d.email}`)
      return { delivered: true, transport: 'resend' }
    } catch (err) {
      // Delivery failure must not fail the order — fall through to the log.
      log('email', 'error', `order ${d.number} send failed: ${String(err)}`)
    }
  }
  log('email', 'info', `order ${d.number} confirmation (no provider):\n${buildText(d)}`)
  return { delivered: false, transport: 'log' }
}

export const __test = { buildText, buildSubject }
