import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { CatalogView, type CatalogSearch } from '@/components/catalog/CatalogView'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { isLocale, type Locale } from '@/i18n/config'
import { getBrands, getModelsByBrand, getSeo } from '@/lib/data'
import { breadcrumbJsonLd, pageParam } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { partsLabel } from '@/lib/rules'
import { brandMeta } from '@/lib/seo/templates'
import { jsonLdHtml } from '@/lib/seo/jsonld'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * Brand page `/brand/<brand>` (§8). Reuses the DLSCatalog listing scoped to one
 * brand — the export has no dedicated brand page, and its brand/model pickers all
 * route to the catalog filtered by brand. Canonical is the clean brand path.
 */

async function findBrand(slug: string) {
  const brands = await getBrands()
  return brands.find((b) => b.slug === slug) ?? null
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; brand: string }>
  searchParams: Promise<CatalogSearch>
}): Promise<Metadata> {
  const { locale, brand } = await params
  if (!isLocale(locale)) return {}
  const b = await findBrand(brand)
  if (!b || !b.slug) return {}
  const [seo, models, sp] = await Promise.all([
    getSeo(locale),
    getModelsByBrand(b.slug, locale),
    searchParams,
  ])
  const count = models.reduce((s, m) => s + m.partsCount, 0)
  const m = brandMeta(seo, b, count > 0 ? partsLabel(count, locale) : '')
  return pageMetadata({
    locale,
    path: `/brand/${b.slug}`,
    title: m.title,
    description: m.description,
    page: pageParam(sp.page),
  })
}

export default async function BrandRoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; brand: string }>
  searchParams: Promise<CatalogSearch>
}) {
  const { locale, brand } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const b = await findBrand(brand)
  if (!b || !b.slug) notFound()
  const search = await searchParams
  const prefix = loc === 'uk' ? '' : '/ru'

  const ld = breadcrumbJsonLd([
    { name: getDictionary(loc).common.home, path: `${prefix}/` },
    { name: getDictionary(loc).catalog.crumb, path: `${prefix}/catalog` },
    { name: b.name, path: `${prefix}/brand/${b.slug}` },
  ])

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(ld) }} />
      <SiteHeader locale={loc} />
      <CatalogView
        locale={loc}
        category={null}
        scope={{ kind: 'brand', brandSlug: b.slug, brandName: b.name }}
        search={search}
      />
      <Footer locale={loc} />
    </>
  )
}
