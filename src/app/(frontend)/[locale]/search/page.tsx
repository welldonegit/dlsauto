import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'

import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { JsonLd } from '@/components/seo/JsonLd'
import { SearchView, type SearchSearch } from '@/components/search/SearchView'
import { isLocale, type Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getExactNumberMatches, getSearchRef } from '@/lib/data'
import { breadcrumbJsonLd, localeAlternates, metadataBase } from '@/lib/meta'
import { getRuOpen } from '@/lib/seo/page-metadata'
import { parseQuery } from '@/lib/search/parse'

/**
 * Search results `/search?q=…` (DLSSearch). noindex (query-driven), canonical on
 * the clean `/search` without params (§8). An exact OEM/cross/SKU match of a
 * single in-stock product redirects straight to its page (DEV_CONTEXT §7); a sold
 * or multi-product match stays on the results page (sold/reserved shown first).
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}
  const ruOpen = await getRuOpen()
  return {
    metadataBase: metadataBase(),
    title: getDictionary(locale).search.metaTitle,
    robots: { index: false, follow: true },
    alternates: localeAlternates(locale, '/search', ruOpen),
  }
}

export default async function SearchRoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<SearchSearch>
}) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const search = await searchParams
  const prefix = loc === 'uk' ? '' : '/ru'
  const q = (search.q ?? '').trim()

  // Exact number → straight to the product (one in-stock match, pure-number query).
  if (q && !search.xn) {
    const ref = await getSearchRef(loc)
    const parsed = parseQuery(q, ref)
    const pureNumber =
      !!parsed.numberNorm && parsed.words.length === 0 && !parsed.brandSlug && !parsed.modelSlug
    if (pureNumber) {
      const matches = await getExactNumberMatches(parsed.numberNorm!, loc)
      if (matches.length === 1 && matches[0].availability === 'in_stock') {
        const m = matches[0]
        redirect(`${prefix}/product/${m.slug ?? m.id}-${m.sku}`)
      }
    }
  }

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Головна', path: `${prefix}/` },
          { name: 'Пошук', path: `${prefix}/search` },
        ])}
      />
      <SiteHeader locale={loc} />
      <SearchView locale={loc} search={search} />
      <Footer locale={loc} />
    </>
  )
}
