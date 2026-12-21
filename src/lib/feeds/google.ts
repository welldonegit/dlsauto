import { productAutoDescription } from '@/lib/auto-description'
import { buildGoogleFeed, type GoogleFeedItem } from '@/integrations/google/merchant'
import type { Product } from '@/payload-types'

import {
  feedBrandName,
  feedImages,
  firstOem,
  oldPrice,
  productAvailability,
  productUrl,
  relName,
  type FeedContext,
} from './product'

/**
 * Google Merchant link (STAGE_FEEDS_2 §3, FEEDS_MAPPING §3, Р76): which products
 * go in and with what values.
 *
 * In: in stock or reserved (reserved → `out_of_stock`), not hidden, with at least
 * one photo (`image_link` is required, placeholders are forbidden). Sold parts
 * are left out — the spec says to drop discontinued items, ours are one-offs.
 */
export function inGoogleFeed(p: Product, siteUrl: string): boolean {
  const a = productAvailability(p)
  if (a !== 'in_stock' && a !== 'reserved') return false
  return feedImages(p, siteUrl).length > 0
}

/**
 * The uk auto description without the dispatch sentence (shipping is not allowed
 * in `description`). The default template carries it on the only `{shipTime}`
 * line, so rendering without a cut-off hour drops exactly that sentence.
 */
export function googleDescription(p: Product, ctx: FeedContext): string {
  return productAutoDescription(ctx.seo, p, {
    sold: false,
    locale: 'uk', // the Google feed is uk only
    cutoffHour: null,
    defaultCity: ctx.defaultCity,
  })
}

export function toGoogleItem(p: Product, ctx: FeedContext): GoogleFeedItem {
  const original = p.isOriginal === 'original'
  const old = oldPrice(p)
  const category = relName(p.category)
  const type = relName(p.partType)
  return {
    id: p.sku,
    title: p.name,
    description: googleDescription(p, ctx),
    link: productUrl(p, ctx.siteUrl),
    images: feedImages(p, ctx.siteUrl),
    availability: productAvailability(p) === 'in_stock' ? 'in_stock' : 'out_of_stock',
    price: old ?? p.price,
    salePrice: old != null ? p.price : null,
    condition: p.conditionLabel === 'new' ? 'new' : 'used',
    productType: [category, type].filter(Boolean).join(' > '),
    // «Only if sure» (spec): brand and MPN only for original parts (FEEDS_MAPPING §3.2).
    brand: original ? feedBrandName(p) : null,
    mpn: original ? firstOem(p) : null,
  }
}

/** Selection + document. Products: uk locale, depth 2, any order (kept). */
export function googleFeed(products: Product[], ctx: FeedContext): { xml: string; count: number } {
  const items = products
    .filter((p) => inGoogleFeed(p, ctx.siteUrl))
    .map((p) => toGoogleItem(p, ctx))
  const xml = buildGoogleFeed(items, {
    title: 'DLSAuto',
    link: ctx.siteUrl,
    description: 'DLSAuto — товари для Google Merchant Center',
  })
  return { xml, count: items.length }
}
