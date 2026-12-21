import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { CatalogView, type CatalogSearch } from '@/components/catalog/CatalogView'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { isLocale, type Locale } from '@/i18n/config'
import { getCategoryTree, getSeo } from '@/lib/data'
import { breadcrumbJsonLd, pageParam } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { partsLabel } from '@/lib/rules'
import { categoryMeta } from '@/lib/seo/templates'
import { jsonLdHtml } from '@/lib/seo/jsonld'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * Category listing `/catalog/<category>` (DLSCatalog scoped to one category).
 * Further filters are query params; canonical is the clean category path (§8).
 */

async function findCategory(slug: string, locale: Locale) {
  const tree = await getCategoryTree(locale)
  return tree.find((c) => c.slug === slug) ?? null
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; category: string }>
  searchParams: Promise<CatalogSearch>
}): Promise<Metadata> {
  const { locale, category } = await params
  if (!isLocale(locale)) return {}
  const [cat, seo, sp] = await Promise.all([
    findCategory(category, locale),
    getSeo(locale),
    searchParams,
  ])
  if (!cat) return {}
  const m = categoryMeta(seo, cat, cat.partsCount > 0 ? partsLabel(cat.partsCount, locale) : '')
  return pageMetadata({
    locale,
    path: `/catalog/${cat.slug}`,
    title: m.title,
    description: m.description,
    page: pageParam(sp.page),
  })
}

export default async function CategoryRoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; category: string }>
  searchParams: Promise<CatalogSearch>
}) {
  const { locale, category } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const cat = await findCategory(category, loc)
  if (!cat || !cat.slug) notFound()
  const search = await searchParams
  const prefix = loc === 'uk' ? '' : '/ru'

  const ld = breadcrumbJsonLd([
    { name: getDictionary(loc).common.home, path: `${prefix}/` },
    { name: getDictionary(loc).catalog.crumb, path: `${prefix}/catalog` },
    { name: cat.name, path: `${prefix}/catalog/${cat.slug}` },
  ])

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(ld) }} />
      <SiteHeader locale={loc} />
      <CatalogView locale={loc} category={{ slug: cat.slug, name: cat.name }} search={search} />
      <Footer locale={loc} />
    </>
  )
}
