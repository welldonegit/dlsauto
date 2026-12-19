import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { HomeSeasonEffects } from '@/components/season/HomeSeasonEffects'
import { JsonLd } from '@/components/seo/JsonLd'
import { isLocale, type Locale } from '@/i18n/config'
import { getPage, getPickupPoints, getSeo, getSettings } from '@/lib/data'
import { faqPageJsonLd } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { storeJsonLd } from '@/lib/seo/jsonld'
import { homeMeta } from '@/lib/seo/templates'

/**
 * Home page `/` (STAGE_3B). Renders the `home` page's block layout (Головна-B)
 * through BlockRenderer, same as the CMS slug route. Title/description come from
 * the page's seo* fields (Payload, per locale) with canonical + hreflang; the
 * page also emits Organization + FAQPage JSON-LD (DEV_CONTEXT §8). In an active
 * Halloween season the bats burst once on load, in Easter the willow catkins
 * fall (client island, DEV_CONTEXT §5).
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}
  const [page, seo] = await Promise.all([getPage('home', locale), getSeo(locale)])
  if (!page) return {}
  const m = homeMeta(seo, page)
  return pageMetadata({ locale, path: '/', title: m.title, description: m.description })
}

type FaqItem = { question?: string | null; answer?: string | null }

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale

  const [page, settings, points] = await Promise.all([
    getPage('home', loc),
    getSettings(loc),
    getPickupPoints(loc),
  ])
  if (!page) notFound()

  // FAQPage from the home FAQ block; Organization + AutoPartsStore from
  // settings + pickup points (§8, §3).
  const faqBlock = (page.layout ?? []).find((b) => b.blockType === 'faq') as
    { items?: FaqItem[] | null } | undefined
  const faqLd = faqBlock?.items?.length ? faqPageJsonLd(faqBlock.items) : null
  const storeLd = storeJsonLd({ settings, points })

  return (
    <>
      <JsonLd data={storeLd} />
      {faqLd ? <JsonLd data={faqLd} /> : null}
      <SiteHeader locale={loc} />
      <main style={{ background: 'var(--color-neutral-50)', color: 'var(--color-neutral-900)' }}>
        <BlockRenderer blocks={page.layout} locale={loc} />
      </main>
      <Footer locale={loc} />
      <HomeSeasonEffects />
    </>
  )
}
