import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { CatalogView, type CatalogSearch } from '@/components/catalog/CatalogView'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { isLocale, type Locale } from '@/i18n/config'
import {
  breadcrumbJsonLd,
  localeAlternates,
  localeRobots,
  metadataBase,
  pageParam,
} from '@/lib/meta'
import { getRuOpen } from '@/lib/seo/page-metadata'
import { jsonLdHtml } from '@/lib/seo/jsonld'

/**
 * Catalog root `/catalog` — the full in-stock listing (DLSCatalog). Filters are
 * query params; the canonical is the clean path (§8). Category index lives on
 * the home `categoriesBlock`; the mega-menu "Усі категорії" points here.
 */

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<CatalogSearch>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}
  const ruOpen = await getRuOpen()
  const page = pageParam((await searchParams).page)
  // Filters/sort collapse to the clean /catalog canonical; only the page number
  // gives a deeper page its own self-referencing canonical (Stage 8a §4).
  const canonPath = page ? `/catalog?page=${page}` : '/catalog'
  const title = page
    ? `Каталог запчастин — DLSAuto — сторінка ${page}`
    : 'Каталог запчастин — DLSAuto'
  return {
    metadataBase: metadataBase(),
    title,
    description:
      'Каталог вживаних автозапчастин з власної розбірки DLSAuto — фільтри за авто, категорією та ціною. Перевірені деталі з фото, відправка в день замовлення.',
    alternates: localeAlternates(locale, canonPath, ruOpen),
    ...(localeRobots(locale, ruOpen) ? { robots: localeRobots(locale, ruOpen) } : {}),
  }
}

export default async function CatalogRoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<CatalogSearch>
}) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const search = await searchParams
  const prefix = loc === 'uk' ? '' : '/ru'

  const ld = breadcrumbJsonLd([
    { name: 'Головна', path: `${prefix}/` },
    { name: 'Каталог', path: `${prefix}/catalog` },
  ])

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(ld) }} />
      <SiteHeader locale={loc} />
      <CatalogView locale={loc} category={null} search={search} />
      <Footer locale={loc} />
    </>
  )
}
