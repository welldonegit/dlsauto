import type { MetadataRoute } from 'next'

import { getSiteUrl, isProductionSite } from '@/lib/env'
import { sitemapShardUrls } from '@/lib/seo/sitemap'

/**
 * robots.txt (Stage 8a §2). Indexing is gated by environment through the single
 * `SITE_ENV` switch (see `isProductionSite`):
 *
 *  • non-production (stage, local, unset) → `Disallow: /` — the whole site is
 *    closed to crawlers. Paired with the `X-Robots-Tag: noindex` header set in
 *    middleware for belt-and-suspenders.
 *  • production → the site is open, with the non-content surfaces closed: the
 *    admin, the REST/GraphQL API, search, checkout, the order-confirmation page,
 *    Обране (favorites), Порівняння (compare) and the secret feed links
 *    (`/feeds/`, STAGE_FEEDS_2). Both locale variants (uk at the
 *    bare path, ru under /ru) are listed. Uploaded media (`/api/media/`) stays
 *    crawlable — product photos feed image search and OG previews — via a more
 *    specific Allow that wins over the `/api/` Disallow.
 *
 * `force-dynamic` so `SITE_ENV`/`DOMAIN` are read at request time, not baked into
 * the image at build (one image serves both stage and prod, §2 / ADR 0008).
 */
export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  const base = getSiteUrl()

  if (!isProductionSite()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] }
  }

  const disallow = [
    '/admin',
    '/api/',
    '/search',
    '/ru/search',
    '/checkout',
    '/ru/checkout',
    '/order/',
    '/ru/order/',
    '/favorites',
    '/ru/favorites',
    '/compare',
    '/ru/compare',
    '/feeds/',
  ]

  return {
    rules: [{ userAgent: '*', allow: ['/', '/api/media/'], disallow }],
    // Next serves the sharded sitemaps at /sitemap/<id>.xml with no auto-index,
    // so list every shard (robots.txt allows multiple Sitemap: lines).
    sitemap: sitemapShardUrls(base),
    host: base,
  }
}
