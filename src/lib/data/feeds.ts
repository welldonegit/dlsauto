import type { Where } from 'payload'

import type { Locale } from '@/i18n/config'
import { getSiteUrl } from '@/lib/env'
import { googleFeed } from '@/lib/feeds/google'
import type { FeedPlatform } from '@/lib/feeds/platforms'
import type { FeedContext } from '@/lib/feeds/product'
import { promFeed } from '@/lib/feeds/prom'
import { getPayloadClient } from '@/lib/payload'
import { VISIBLE_WHERE } from '@/lib/rules'
import type { Product } from '@/payload-types'

import { getPickupPoints, getSeo, getSettings } from './index'

/**
 * Data of the Prom / Google feed links (STAGE_FEEDS_2). Not wrapped in
 * `unstable_cache` on purpose:
 *  - the key must stop working the moment «Змінити ключ» is pressed;
 *  - a whole-catalog document at depth 2 is far over the 2 MB cache entry
 *    limit (ADR 0006), and a platform fetches the link a few times a day.
 * The small inputs (seo templates, settings, pickup points) come from the cached
 * readers. Route handlers only — no cookies / headers are read here.
 */

const PAGE = 200

export type FeedLinkSettings = { key: string | null; newSince: Date | null }

/** Key and «нові з» of one platform from the `feeds` global (staff-only; Local API). */
export async function getFeedLinkSettings(platform: FeedPlatform): Promise<FeedLinkSettings> {
  const payload = await getPayloadClient()
  const feeds = (await payload.findGlobal({ slug: 'feeds', depth: 0 })) as unknown as Record<
    string,
    { key?: string | null; newSince?: string | null } | undefined
  >
  const g = feeds[platform]
  const since = g?.newSince ? new Date(g.newSince) : null
  return {
    key: g?.key || null,
    newSince: since && !Number.isNaN(since.getTime()) ? since : null,
  }
}

async function feedContext(locale: Locale): Promise<FeedContext> {
  const [seo, settings, pickups] = await Promise.all([
    getSeo(locale),
    getSettings(locale),
    getPickupPoints(locale),
  ])
  return {
    siteUrl: getSiteUrl(),
    seo,
    cutoffHour: settings.dispatchCutoffHour ?? null,
    defaultCity: (pickups.find((p) => p.isDefault) ?? pickups[0])?.name ?? null,
  }
}

async function findAll(where: Where, locale: Locale): Promise<Product[]> {
  const payload = await getPayloadClient()
  const out: Product[] = []
  for (let page = 1; ; page++) {
    const res = await payload.find({
      collection: 'products',
      where,
      locale,
      depth: 2,
      sort: 'sku',
      limit: PAGE,
      page,
      overrideAccess: true,
    })
    out.push(...res.docs)
    if (!res.hasNextPage) break
  }
  return out
}

/**
 * Google Merchant document. DB pre-filter: `status = in_stock` (reserved and
 * sold-by-quantity keep that status — Р39); the exact rule (in stock or
 * reserved, with a photo) is `inGoogleFeed`.
 */
export async function getGoogleFeed(): Promise<{ xml: string; count: number }> {
  const [ctx, products] = await Promise.all([
    feedContext('uk'),
    findAll({ and: [{ status: { equals: 'in_stock' } }, ...VISIBLE_WHERE] }, 'uk'),
  ])
  return googleFeed(products, ctx)
}

/**
 * Prom document. DB pre-filter: no `promId`, not hidden, created on/after «нові
 * з»; the exact rule is `inPromFeed`. Each product is read in uk and ru.
 */
export async function getPromFeed(
  newSince: Date | null,
): Promise<{ xml: string; count: number; noGroup: string[] }> {
  const where: Where = {
    and: [
      { or: [{ promId: { exists: false } }, { promId: { equals: '' } }] },
      ...VISIBLE_WHERE,
      ...(newSince ? [{ createdAt: { greater_than_equal: newSince.toISOString() } }] : []),
    ],
  }
  const [ctxUk, ctxRu, uk] = await Promise.all([
    feedContext('uk'),
    feedContext('ru'),
    findAll(where, 'uk'),
  ])
  const ru = uk.length ? await findAll({ id: { in: uk.map((p) => p.id) } }, 'ru') : []
  return promFeed(uk, new Map(ru.map((p) => [p.id, p])), { uk: ctxUk, ru: ctxRu }, { newSince })
}

/** The document of a link platform (KeyCRM has no link — files only). */
export async function getFeedDocument(
  platform: Extract<FeedPlatform, 'prom' | 'google'>,
  settings: FeedLinkSettings,
): Promise<{ xml: string; count: number; noGroup?: string[] }> {
  return platform === 'prom' ? getPromFeed(settings.newSince) : getGoogleFeed()
}
