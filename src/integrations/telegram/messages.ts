/**
 * Message texts for the managers' chat (DEV_CONTEXT §6). uk, Kyiv time,
 * Telegram HTML; customer input escaped, capped at 4096 characters.
 */
import { SERVICE_FORMS, type LeadType } from '@/lib/leads/validate'

import { TELEGRAM_MAX, esc, fitTelegram, link } from './html'

export type TelegramProduct = { name: string; sku: string; url: string }

export type OrderTelegramData = {
  number: string
  createdAt: Date
  customer: { name: string; phone: string; email?: string }
  delivery: {
    /** «Нова пошта» / «Delivery» / «Самовивіз». */
    carrier: string
    kind?: 'branch' | 'locker' | 'door' | 'pickup'
    city?: string
    /** Branch / locker / address text, or the pickup point address. */
    point?: string
  }
  payment: { label: string; prepayment?: number }
  comment?: string
  items: { name: string; sku: string; qty: number; price: number }[]
  total: number
  utm?: Record<string, string>
  adminUrl: string
}

export type LeadTelegramData = {
  createdAt: Date
  type: LeadType
  name?: string
  phone: string
  message?: string
  product?: TelegramProduct
  photoCount: number
  pageUrl?: string
  utm?: Record<string, string>
  adminUrl: string
}

export type ReviewTelegramData = {
  createdAt: Date
  rating: number
  author: string
  text: string
  phone?: string
  product?: TelegramProduct
  adminUrl: string
}

// ---------------------------------------------------------------- helpers

/** «08.12.2026, 13:38 (Київ)». */
export function kyivDateTime(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('day')}.${get('month')}.${get('year')}, ${get('hour')}:${get('minute')} (Київ)`
}

/** «12 500 ₴». */
export function money(n: number): string {
  const [int, frac] = (Math.round(n * 100) / 100).toFixed(2).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${grouped}${frac === '00' ? '' : `,${frac}`} ₴`
}

/** 1 позиція, 2 позиції, 5 позицій. */
export function positions(n: number): string {
  const m10 = n % 10
  const m100 = n % 100
  const word =
    m10 === 1 && m100 !== 11
      ? 'позиція'
      : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)
        ? 'позиції'
        : 'позицій'
  return `${n} ${word}`
}

/** «UTM: source / medium / campaign»; no marks → null (no line). */
export function utmLine(utm?: Record<string, string>): string | null {
  const keys = ['source', 'medium', 'campaign'] as const
  if (!utm || !keys.some((k) => utm[k])) return null
  return `UTM: ${keys.map((k) => esc(utm[k] || '—')).join(' / ')}`
}

const field = (label: string, value?: string | null): string | null =>
  value ? `${label}: ${esc(value)}` : null

const productLine = (p?: TelegramProduct): string | null =>
  p ? `Товар: ${link(p.url, p.name)} · ${esc(p.sku)}` : null

const adminLine = (url: string) => link(url, 'Відкрити в адмінці')

/**
 * Join the message; if it is over the limit, shorten the free text the
 * customer typed (`free`) first, so the header and the admin link stay.
 * `build` gets the free text already escaped.
 */
function compose(build: (free: string) => (string | null)[], free = ''): string {
  const render = (f: string) =>
    build(f)
      .filter((l): l is string => l !== null)
      .join('\n')
  let raw = free
  let html = render(esc(raw))
  while (html.length > TELEGRAM_MAX && raw.length > 0) {
    // Escaping can grow a character up to 6×: cut the raw text in proportion.
    const escLen = esc(raw).length
    const target = escLen - (html.length - TELEGRAM_MAX) - 1
    raw = raw.slice(0, Math.max(0, Math.floor((raw.length * target) / escLen))).trimEnd()
    html = render(`${esc(raw)}…`)
  }
  return fitTelegram(html)
}

// ---------------------------------------------------------------- order

const DELIVERY_KIND: Record<NonNullable<OrderTelegramData['delivery']['kind']>, string> = {
  branch: 'відділення',
  locker: 'поштомат',
  door: 'адреса',
  pickup: '',
}

function deliveryLine(d: OrderTelegramData['delivery']): string {
  const where = [d.city, d.point].filter(Boolean).join(', ')
  if (d.kind === 'pickup') return `Доставка: ${esc(d.carrier)}${where ? ` — ${esc(where)}` : ''}`
  const kind = d.kind ? DELIVERY_KIND[d.kind] : ''
  return `Доставка: ${esc(d.carrier)}${kind ? `, ${kind}` : ''}${where ? ` — ${esc(where)}` : ''}`
}

export function orderMessage(d: OrderTelegramData): string {
  const pay =
    d.payment.prepayment && d.payment.prepayment > 0
      ? `Оплата: ${esc(d.payment.label)}, передплата ${money(d.payment.prepayment)}`
      : `Оплата: ${esc(d.payment.label)}`
  return compose(
    (comment) => [
      `<b>Замовлення № ${esc(d.number)}</b>`,
      kyivDateTime(d.createdAt),
      '',
      field('Імʼя', d.customer.name),
      field('Телефон', d.customer.phone),
      field('Email', d.customer.email),
      deliveryLine(d.delivery),
      pay,
      comment ? `Коментар: ${comment}` : null,
      '',
      'Товари:',
      ...d.items.map(
        (i) => `— ${esc(i.name)} · ${esc(i.sku)} × ${i.qty} — ${money(i.price * i.qty)}`,
      ),
      `Разом: ${positions(d.items.length)}, ${money(d.total)}`,
      utmLine(d.utm),
      adminLine(d.adminUrl),
    ],
    d.comment,
  )
}

// ---------------------------------------------------------------- lead

/** «Ремонт паливної апаратури» is an `sto` lead whose message starts with its «Послуга» line. */
export function leadTypeLabel(type: LeadType, message?: string): string {
  switch (type) {
    case 'callback':
      return 'Замовити дзвінок'
    case 'ask-about-part':
      return 'Запитати про деталь'
    case 'sto':
      return (message ?? '').split('\n', 1)[0] === `Послуга: ${SERVICE_FORMS.fuel}`
        ? SERVICE_FORMS.fuel
        : 'Запис на СТО'
    case 'buyout':
      return 'Викуп авто'
    case 'car-order':
      return 'Пригін авто'
    case 'vacancy':
      return 'Відгук на вакансію'
  }
}

export function leadMessage(d: LeadTelegramData): string {
  return compose(
    (message) => [
      `<b>Заявка: ${esc(leadTypeLabel(d.type, d.message))}</b>`,
      kyivDateTime(d.createdAt),
      '',
      field('Імʼя', d.name),
      field('Телефон', d.phone),
      message ? `Повідомлення:\n${message}` : null,
      productLine(d.product),
      d.photoCount > 0 ? `Фото: ${d.photoCount}` : null,
      d.pageUrl ? `Сторінка: ${link(d.pageUrl, d.pageUrl)}` : null,
      utmLine(d.utm),
      adminLine(d.adminUrl),
    ],
    d.message,
  )
}

/**
 * Caption of the lead's photos (owner 14.12): which lead they belong to — its
 * kind and number — and nothing about the customer (no name, no phone).
 */
export function leadPhotosCaption(d: {
  id: number | string
  type: LeadType
  message?: string
}): string {
  return `<b>Фото до заявки №${esc(String(d.id))}</b>\n${esc(leadTypeLabel(d.type, d.message))}`
}

// ---------------------------------------------------------------- review

export function stars(rating: number): string {
  const r = Math.min(5, Math.max(0, Math.round(rating)))
  return `${'★'.repeat(r)}${'☆'.repeat(5 - r)} ${r}/5`
}

export function reviewMessage(d: ReviewTelegramData): string {
  return compose(
    (text) => [
      `<b>Відгук ${stars(d.rating)}</b>`,
      'Чекає модерації',
      kyivDateTime(d.createdAt),
      '',
      field('Імʼя', d.author),
      field('Телефон', d.phone),
      productLine(d.product),
      `Текст:\n${text}`,
      adminLine(d.adminUrl),
    ],
    d.text,
  )
}

// ---------------------------------------------------------------- prices (Р92)

/** KeyCRM prices could not be read for ~3 rounds (STAGE_PRICE_SYNC_1). */
export function priceReadFailedMessage(d: { minutes: number; at: Date }): string {
  return [
    '<b>Ціни з KeyCRM не читаються</b>',
    kyivDateTime(d.at),
    '',
    `KeyCRM не відповідає вже ~${d.minutes} хв. Сайт тримає попередні ціни, на Prom нічого не йде.`,
  ].join('\n')
}

/** A round found more price changes than the pause limit — confirm in the admin. */
export function pricePauseMessage(d: {
  count: number
  sample: { sku: string; from: number; to: number }[]
  at: Date
  adminUrl: string
}): string {
  return fitTelegram(
    [
      `<b>Змінилося ${d.count} цін у KeyCRM — підтвердіть</b>`,
      kyivDateTime(d.at),
      '',
      'Сайт їх не застосував (більше 50 за коло). Перевірте список і натисніть «Застосувати ціни з KeyCRM».',
      ...d.sample.map((s) => `${esc(s.sku)}: ${money(s.from)} → ${money(s.to)}`),
      d.count > d.sample.length ? `… ще ${d.count - d.sample.length}` : null,
      link(d.adminUrl, 'Відкрити список в адмінці'),
    ]
      .filter((l): l is string => l !== null)
      .join('\n'),
  )
}

/** A price did not reach Prom after the attempts. */
export function pricePushFailedMessage(d: {
  sku: string
  price: number
  error: string
  attempts: number
  adminUrl: string
}): string {
  return fitTelegram(
    [
      '<b>Ціна не дійшла на Prom</b>',
      `${esc(d.sku)}: ${money(d.price)}, спроб ${d.attempts}`,
      `Помилка: ${esc(d.error)}`,
      adminLine(d.adminUrl),
    ].join('\n'),
  )
}
