'use server'

/**
 * `submitReview` — the server action of the site's «Залишити відгук» dialog
 * (STAGE_FORMS_24B). Wires {@link acceptReview} to Payload (`reviews`,
 * `products`), the client IP (rate limit) and the manager email. Headers are
 * read here, inside the action — never on a page's top level (stage 9).
 */
import { headers } from 'next/headers'

import { log } from '@/integrations/http'
import { availability } from '@/lib/rules/availability'
import { sendReviewNotification } from '@/integrations/email'
import { reviewMessage } from '@/integrations/telegram'
import { resolveClientIp } from '@/lib/client-ip'
import { getSettings } from '@/lib/data'
import { getSiteUrl } from '@/lib/env'
import { getPayloadClient } from '@/lib/payload'
import { checkRateLimit } from '@/lib/rate-limit'
import { enqueueTelegram } from '@/lib/telegram/outbox'

import { type ReviewInput, type ReviewResult, acceptReview } from './submit'

export async function submitReview(input: ReviewInput): Promise<ReviewResult> {
  try {
    const payload = await getPayloadClient()
    const site = getSiteUrl()
    return await acceptReview(input, {
      async hasRecent(text, productId, since) {
        const r = await payload.find({
          collection: 'reviews',
          where: {
            and: [
              { text: { equals: text } },
              productId ? { product: { equals: productId } } : { product: { exists: false } },
              { createdAt: { greater_than_equal: since.toISOString() } },
            ],
          },
          limit: 1,
          depth: 0,
          pagination: false,
        })
        return r.docs.length > 0
      },
      async create(data) {
        const doc = await payload.create({ collection: 'reviews', data, depth: 0 })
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
      allow: checkRateLimit,
      ip: async () => resolveClientIp(await headers()),
      async notify({ id, data, product, page }) {
        const productLink = product
          ? { name: product.name, sku: product.sku, url: `${site}${product.path}` }
          : undefined
        const adminUrl = `${site}/admin/collections/reviews/${id}`
        // Telegram: one outbox row, sent by the worker (never throws).
        await enqueueTelegram(payload, {
          kind: 'review',
          refId: id,
          text: reviewMessage({
            createdAt: new Date(),
            rating: data.rating,
            author: data.author,
            text: data.text,
            phone: data.phone,
            product: productLink,
            adminUrl,
          }),
        })
        const settings = await getSettings('uk').catch(() => null)
        await sendReviewNotification({
          to: settings?.notifyEmail ?? '',
          id,
          author: data.author,
          rating: data.rating,
          text: data.text,
          phone: data.phone,
          product: productLink,
          pageUrl: page ? `${site}${page}` : undefined,
          adminUrl,
        })
      },
      log: (level, msg) => log('reviews', level, msg),
    })
  } catch {
    log('reviews', 'error', 'review intake failed')
    return { ok: false, error: 'server' }
  }
}
