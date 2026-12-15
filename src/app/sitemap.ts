import type { MetadataRoute } from 'next'
import { connection } from 'next/server'

import {
  getBrands,
  getCategoryTree,
  getSitemapModels,
  getSitemapPages,
  getSitemapPartTypeModels,
  getSitemapProducts,
  getSitemapVacancies,
} from '@/lib/data'
import { getSiteUrl } from '@/lib/env'
import { getRuOpen } from '@/lib/seo/page-metadata'
import { SITEMAP_SHARDS } from '@/lib/seo/sitemap'

/**
 * Dynamic XML sitemap (Stage 8a §3, DEV_CONTEXT §8). Lists the home page, CMS
 * pages, categories, brands, models, vacancies and every indexable product —
 * in-stock AND sold (sold pages live on, Р39) — but never hidden or in-review
 * ones. Each
 * entry carries hreflang alternates for uk / ru / x-default (uk is canonical) —
 * only while the ru version is open to indexing (SEO C1, `ruIndexed`).
 *
 * Built from the data layer, so it is cached and refreshed by the same tags as
 * the pages themselves (an admin edit or the KeyCRM stock webhook updates it).
 *
 * Split into files (`generateSitemaps`): products are sharded across a fixed
 * number of child sitemaps served at `/sitemap/<id>.xml`. Next does not generate
 * a `/sitemap.xml` index for these, so robots.txt advertises every shard URL
 * (`sitemapShardUrls`). The shard count is constant, so `generateSitemaps` needs
 * no DB to enumerate the shards at build.
 *
 * The sharded sitemap template runs `generateStaticParams`, so Next would try to
 * prerender every shard at build — which needs the DB. `connection()` opts the
 * body into request-time rendering (bailing the build prerender), so `next build`
 * never touches Postgres (ADR 0008) while each shard still resolves its own id.
 */
export async function generateSitemaps(): Promise<{ id: number }[]> {
  return Array.from({ length: SITEMAP_SHARDS }, (_, id) => ({ id }))
}

/**
 * One sitemap entry: uk URL as canonical, with uk/ru/x-default alternates while
 * the ru version is open to indexing (`ruIndexed`, SEO C1); closed → the uk URL
 * alone, no /ru address anywhere in the sitemap.
 */
function entry(
  path: string,
  lastModified: string | Date | null | undefined,
  ruOpen: boolean,
): MetadataRoute.Sitemap[number] {
  const base = getSiteUrl()
  const uk = `${base}${path}`
  const ru = `${base}/ru${path === '/' ? '' : path}`
  return {
    url: uk,
    ...(lastModified ? { lastModified } : {}),
    ...(ruOpen ? { alternates: { languages: { uk, ru, 'x-default': uk } } } : {}),
  }
}

export default async function sitemap({
  id,
}: {
  // Next 16 passes the shard id as a Promise<string> (the base id without the
  // `.xml` extension) — it must be awaited; `Number(id)` on the Promise is NaN.
  id: Promise<string>
}): Promise<MetadataRoute.Sitemap> {
  await connection() // defer the DB reads to request time (no DB at build)
  const shardId = Number(await id)
  const [products, ruOpen] = await Promise.all([getSitemapProducts(), getRuOpen()])
  const e = (path: string, lastModified?: string | Date | null) => entry(path, lastModified, ruOpen)
  const shard = products.filter((_, i) => i % SITEMAP_SHARDS === shardId)
  const out: MetadataRoute.Sitemap = shard.map((p) => e(`/product/${p.slug}-${p.sku}`, p.updatedAt))

  // The non-product URLs (home, pages, categories, brands, models) all live in
  // the first shard — small and stable, no need to spread them.
  if (shardId === 0) {
    const [pages, cats, brands, models, combos, vacancies] = await Promise.all([
      getSitemapPages(),
      getCategoryTree(),
      getBrands(),
      getSitemapModels(),
      getSitemapPartTypeModels(),
      getSitemapVacancies(),
    ])
    out.unshift(
      e('/'),
      e('/catalog'),
      ...pages.map((p) => e(`/${p.slug}`, p.updatedAt)),
      ...cats.filter((c) => c.slug).map((c) => e(`/catalog/${c.slug}`, c.updatedAt)),
      ...brands.filter((b) => b.slug).map((b) => e(`/brand/${b.slug}`, b.updatedAt)),
      ...models.map((m) => e(`/brand/${m.brandSlug}/${m.slug}`, m.updatedAt)),
      // «тип + модель» pages that reached the index threshold (Stage 8c).
      ...combos.map((c) =>
        e(`/brand/${c.brandSlug}/${c.modelSlug}/${c.partTypeSlug}`, c.updatedAt),
      ),
      // «Вакансії» and each published vacancy (STAGE_VACANCIES).
      e('/vacancies'),
      ...vacancies.map((v) => e(`/vacancies/${v.slug}`, v.updatedAt)),
    )
  }

  return out
}
