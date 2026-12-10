/**
 * Message texts for the managers' chat (DEV_CONTEXT §6). uk, Kyiv time,
 * Telegram HTML; customer input escaped, capped at 4096 characters.
 */
import type { LeadType } from '@/lib/leads/validate'

import { esc, fitTelegram, link } from './html'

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

export function orderMessage(d: OrderTelegramData): string {
  return fitTelegram(
    [`<b>Замовлення № ${esc(d.number)}</b>`, link(d.adminUrl, 'Відкрити в адмінці')].join('\n'),
  )
}

export function leadMessage(d: LeadTelegramData): string {
  return fitTelegram([`<b>Заявка</b>`, link(d.adminUrl, 'Відкрити в адмінці')].join('\n'))
}

export function reviewMessage(d: ReviewTelegramData): string {
  return fitTelegram([`<b>Відгук</b>`, link(d.adminUrl, 'Відкрити в адмінці')].join('\n'))
}
