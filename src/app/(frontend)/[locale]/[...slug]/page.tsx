import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import { LegalPage, type Requisites } from '@/components/blocks/LegalPage'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { JsonLd } from '@/components/seo/JsonLd'
import { isLocale, type Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getPage, getPickupPoints, getSeo, getSettings, RESERVED_PAGE_SLUGS } from '@/lib/data'
import { breadcrumbJsonLd } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { pageMeta } from '@/lib/seo/templates'
import type { Page } from '@/payload-types'

/**
 * CMS pages addressed by slug (STAGE_3A). Explicit routes (contacts, ui) take
 * precedence; everything else resolves here. A missing or unpublished page —
 * or a multi-segment path we don't serve yet — triggers the real 404
 * (not-found.tsx). Catalog/brand/product (multi-segment) arrive in later stages.
 *
 * A page whose layout is a single richText block renders as a legal page
 * (sticky ToC + rich text); anything else renders through BlockRenderer.
 */

type Params = { locale: string; slug: string[] }

async function resolvePage(locale: string, slug: string[]) {
  if (!isLocale(locale) || slug.length !== 1) return null
  // `home` is the `/` route and `404` is handled by not-found.tsx — neither is a
  // standalone page, so /home and /404 must 404, not render stale CMS content
  // (Stage 8a §5). Both are also excluded from the sitemap (same set).
  if (RESERVED_PAGE_SLUGS.has(slug[0])) return null
  const page = await getPage(slug[0], locale)
  return page ? { page, locale, slug: slug[0] } : null
}

/** A page is "legal" when its whole layout is one richText block. */
function legalContent(page: Page) {
  const layout = page.layout ?? []
  if (layout.length === 1 && layout[0].blockType === 'richText') {
    return layout[0].content
  }
  return null
}

async function ofertaRequisites(locale: Locale): Promise<Requisites> {
  const [settings, points] = await Promise.all([getSettings(locale), getPickupPoints(locale)])
  const point = points.find((p) => p.isDefault) ?? points[0]
  const shopAddress = point ? [point.name, point.address].filter(Boolean).join(', ') : null
  return {
    ...settings.fop,
    phone: settings.phones?.[0]?.number ?? null,
    email: settings.email ?? null,
    shopAddress: shopAddress || null,
  }
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { locale, slug } = await params
  const resolved = await resolvePage(locale, slug)
  if (!resolved) return {}
  const seo = await getSeo(resolved.locale)
  const m = pageMeta(seo, resolved.page)
  return pageMetadata({
    locale: resolved.locale,
    path: `/${resolved.slug}`,
    title: m.title,
    description: m.description,
  })
}

export default async function CmsPage({ params }: { params: Promise<Params> }) {
  const { locale, slug } = await params
  const resolved = await resolvePage(locale, slug)
  if (!resolved) notFound()

  const { page, locale: loc } = resolved as { page: Page; locale: Locale; slug: string }
  const dict = getDictionary(loc)
  const legal = legalContent(page)

  const crumbJsonLd = breadcrumbJsonLd([
    { name: dict.common.home, path: loc === 'uk' ? '/' : '/ru' },
    { name: page.title, path: loc === 'uk' ? `/${resolved.slug}` : `/ru/${resolved.slug}` },
  ])

  // Оферта shows the ФОП requisites from settings plus the shop contacts — first
  // phone and email from settings, the default pickup point's address (owner
  // 09.12, no new fields); the other text pages do not.
  const requisites = resolved.slug === 'oferta' ? await ofertaRequisites(loc) : undefined

  return (
    <>
      <JsonLd data={crumbJsonLd} />
      <SiteHeader locale={loc} />
      <main style={{ background: 'var(--color-neutral-50)', color: 'var(--color-neutral-900)' }}>
        {legal ? (
          <>
            <LegalPage
              title={page.title}
              content={legal}
              updatedAt={page.updatedAt}
              locale={loc}
              labels={{
                home: dict.common.home,
                contents: dict.legal.contents,
                updated: dict.legal.updated,
                requisites: dict.legal.requisites,
                phone: dict.legal.phone,
                email: dict.legal.email,
                shopAddress: dict.legal.shopAddress,
                edrpou: dict.legal.edrpou,
              }}
              requisites={requisites}
            />
          </>
        ) : (
          <BlockRenderer blocks={page.layout} locale={loc} />
        )}
      </main>
      <Footer locale={loc} />
    </>
  )
}
