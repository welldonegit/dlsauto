'use server'

/**
 * `submitLead` — the server action every lead form posts to (STAGE_LEADS §2).
 * Wires {@link acceptLead} to Payload (`leads`, `products`), the first-touch UTM
 * cookie, the client IP (rate limit) and the manager email. Cookies and headers
 * are read here, inside the action — never on a page's top level (stage 9).
 */
import { cookies, headers } from 'next/headers'

import { log } from '@/integrations/http'
import { availability } from '@/lib/rules/availability'
import { sendLeadNotification } from '@/integrations/email'
import { leadMessage, leadPhotosCaption } from '@/integrations/telegram'
import { resolveClientIp } from '@/lib/client-ip'
import { getSettings } from '@/lib/data'
import { getSiteUrl } from '@/lib/env'
import { getPayloadClient } from '@/lib/payload'
import { checkRateLimit } from '@/lib/rate-limit'
import { enqueueTelegram } from '@/lib/telegram/outbox'

import { pickAttachable } from './photos'
import { type LeadResult, acceptLead } from './submit'
import type { LeadInput, LeadType } from './validate'
import { parseUtmCookie } from './validate'

export type { LeadResult } from './submit'

/** uk labels — the same as the `leads.type` options in the admin. */
const TYPE_LABEL: Record<LeadType, string> = {
  callback: 'Замовити дзвінок',
  'ask-about-part': 'Запитати про деталь',
  sto: 'СТО',
  buyout: 'Викуп авто',
  'car-order': 'Пригін авто',
  vacancy: 'Відгук на вакансію',
}

export async function submitLead(input: LeadInput): Promise<LeadResult> {
  try {
    const payload = await getPayloadClient()
    const site = getSiteUrl()
    return await acceptLead(input, {
      async hasRecent(phone, type, since, topic) {
        const r = await payload.find({
          collection: 'leads',
          where: {
            and: [
              { phone: { equals: phone } },
              { type: { equals: type } },
              { createdAt: { greater_than_equal: since.toISOString() } },
            ],
          },
          // A vacancy reply is a repeat only for the same vacancy: look at the
          // first message line of the phone's recent replies (a handful at most).
          limit: topic ? 50 : 1,
          depth: 0,
          pagination: false,
          ...(topic ? { select: { message: true } } : {}),
        })
        if (!topic) return r.docs.length > 0
        return r.docs.some((d) => (d.message ?? '').split('\n', 1)[0] === topic)
      },
      async create(data) {
        const doc = await payload.create({ collection: 'leads', data, depth: 0 })
        return { id: doc.id }
      },
      async findProduct(id) {
        const p = await payload
          .findByID({ collection: 'products', id, depth: 0, locale: 'uk' })
          .catch(() => null)
        if (!p || availability({ status: p.status, lifecycle: p.lifecycle }) === 'hidden')
          return null
        return { name: p.name, sku: p.sku, path: `/product/${p.slug ?? p.id}-${p.sku}` }
      },
      async findVacancy(slug) {
        const r = await payload.find({
          collection: 'vacancies',
          where: { and: [{ slug: { equals: slug } }, { published: { equals: true } }] },
          locale: 'uk',
          limit: 1,
          depth: 0,
          pagination: false,
        })
        return r.docs[0]?.title ?? null
      },
      async claimPhotos(ids, token, now) {
        const r = await payload.find({
          collection: 'lead-photos',
          where: { id: { in: ids } },
          limit: ids.length,
          depth: 0,
          pagination: false,
          overrideAccess: true,
          select: { formToken: true, lead: true, createdAt: true },
        })
        return pickAttachable(r.docs, ids, token, now)
      },
      async attachPhotos(leadId, ids) {
        await payload.update({
          collection: 'lead-photos',
          where: { id: { in: ids } },
          data: { lead: Number(leadId) },
          overrideAccess: true,
          depth: 0,
        })
      },
      allow: checkRateLimit,
      ip: async () => resolveClientIp(await headers()),
      utm: async () => parseUtmCookie((await cookies()).get('dls_utm')?.value),
      async notify({ id, data, product, page }) {
        const productLink = product
          ? { name: product.name, sku: product.sku, url: `${site}${product.path}` }
          : undefined
        const adminUrl = `${site}/admin/collections/leads/${id}`
        // Telegram: one outbox row, sent by the worker (never throws).
        await enqueueTelegram(payload, {
          kind: 'lead',
          refId: id,
          text: leadMessage({
            createdAt: new Date(),
            type: data.type,
            name: data.name,
            phone: data.phone,
            message: data.message,
            product: productLink,
            photoCount: data.photo?.length ?? 0,
            pageUrl: page ? `${site}${page}` : undefined,
            utm: data.utm,
            adminUrl,
          }),
        })
        // Its photos — a row of their own, sent after the message (owner 14.12).
        if (data.photo?.length)
          await enqueueTelegram(payload, {
            kind: 'lead-photos',
            refId: id,
            text: leadPhotosCaption({ id, type: data.type, message: data.message }),
          })
        const settings = await getSettings('uk').catch(() => null)
        await sendLeadNotification({
          to: settings?.notifyEmail ?? '',
          id,
          typeLabel: TYPE_LABEL[data.type],
          name: data.name,
          phone: data.phone,
          message: data.message,
          product: productLink,
          pageUrl: page ? `${site}${page}` : undefined,
          utm: data.utm,
          photoCount: data.photo?.length ?? 0,
          adminUrl,
        })
      },
      log: (level, msg) => log('leads', level, msg),
    })
  } catch {
    log('leads', 'error', 'lead intake failed')
    return { ok: false, error: 'server' }
  }
}
