import { getSiteUrl } from '@/lib/env'

/**
 * Sitemap sharding (Stage 8a §3). Products are split across a fixed number of
 * child sitemaps so no single file nears Google's 50k-URL limit as the catalog
 * grows. The count is constant (DB-free) so `generateSitemaps` can enumerate the
 * shards at build without a database (ADR 0008). Next serves each at
 * `/sitemap/<id>.xml`; there is no auto-generated `/sitemap.xml` index, so
 * robots.txt lists every shard URL (robots.txt allows multiple `Sitemap:` lines).
 *
 * Shared by `app/sitemap.ts` (producer) and `app/robots.ts` (advertiser) and the
 * `check:seo` audit (reconciliation) so the three never drift.
 */
export const SITEMAP_SHARDS = 4

/** Absolute URLs of every sitemap shard, for robots.txt and the audit. */
export function sitemapShardUrls(base: string = getSiteUrl()): string[] {
  return Array.from({ length: SITEMAP_SHARDS }, (_, id) => `${base}/sitemap/${id}.xml`)
}
