import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'

import { CatalogView, type CatalogSearch } from '@/components/catalog/CatalogView'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { isLocale, type Locale } from '@/i18n/config'
import {
  getBrands,
  getModelsByBrand,
  getPartTypeBySlug,
  getPartTypeModelCount,
  getSeo,
  type PartTypeLite,
} from '@/lib/data'
import { breadcrumbJsonLd, coreMetadata, pageParam } from '@/lib/meta'
import { getRuOpen } from '@/lib/seo/page-metadata'
import { modelLabel, partsLabel } from '@/lib/rules'
import type { Brand, Model } from '@/payload-types'
import { comboState } from '@/lib/seo/combo'
import { partTypeModelMeta } from '@/lib/seo/templates'
import { jsonLdHtml } from '@/lib/seo/jsonld'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * «Part type + model» landing `/brand/<brand>/<model>/<type>` (§8, Stage 8c).
 * Reuses the DLSCatalog listing scoped to one part type on one model (its own
 * products + the ones that fit it via alsoFits, in stock — same rule as the
 * catalog). State by in-stock count (`comboState`): ≥3 indexed + self-canonical
 * + in the sitemap; 1–2 opens but noindex; 0 → temporary redirect to the model
 * page. Filters/sort stay in the query and canonicalize to the clean address.
 */

type Resolved = { brand: Brand; model: Model; partType: PartTypeLite }

async function resolve(
  brandSlug: string,
  modelSlug: string,
  typeSlug: string,
  locale: Locale,
): Promise<Resolved | null> {
  const brands = await getBrands()
  const brand = brands.find((b) => b.slug === brandSlug) ?? null
  if (!brand?.slug) return null
  const [models, partType] = await Promise.all([
    getModelsByBrand(brand.slug, locale),
    getPartTypeBySlug(typeSlug, locale),
  ])
  const model = models.find((m) => m.slug === modelSlug) ?? null
  if (!model?.slug || !partType) return null
  return { brand, model, partType }
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; brand: string; model: string; type: string }>
  searchParams: Promise<CatalogSearch>
}): Promise<Metadata> {
  const { locale, brand, model, type } = await params
  if (!isLocale(locale)) return {}
  const loc = locale as Locale
  const [r, seo, sp, ruOpen] = await Promise.all([
    resolve(brand, model, type, loc),
    getSeo(loc),
    searchParams,
    getRuOpen(),
  ])
  if (!r) return {}
  const count = await getPartTypeModelCount(r.partType.slug, r.model.slug as string)
  const state = comboState(count)
  if (state === 'redirect') return {}
  const m = partTypeModelMeta(
    seo,
    r.partType,
    r.brand,
    r.model,
    count > 0 ? partsLabel(count, loc) : '',
  )
  return {
    ...coreMetadata({
      locale: loc,
      path: `/brand/${r.brand.slug}/${r.model.slug}/${r.partType.slug}`,
      title: m.title,
      description: m.description,
      page: pageParam(sp.page),
      ruOpen,
    }),
    // ≥3 → indexable; 1–2 → opens but noindex (Stage 8c); /ru while closed — noindex (SEO C1).
    robots: { index: state === 'index' && (loc === 'uk' || ruOpen), follow: true },
  }
}

export default async function PartTypeModelRoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; brand: string; model: string; type: string }>
  searchParams: Promise<CatalogSearch>
}) {
  const { locale, brand, model, type } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const r = await resolve(brand, model, type, loc)
  if (!r) notFound()

  const prefix = loc === 'uk' ? '' : '/ru'
  const count = await getPartTypeModelCount(r.partType.slug, r.model.slug as string)
  // 0 products → temporary redirect to the model page (the combo may refill).
  if (comboState(count) === 'redirect') {
    redirect(`${prefix}/brand/${r.brand.slug}/${r.model.slug}`)
  }

  const search = await searchParams
  const label = modelLabel(r.model)

  const ld = breadcrumbJsonLd([
    { name: getDictionary(loc).common.home, path: `${prefix}/` },
    { name: getDictionary(loc).catalog.crumb, path: `${prefix}/catalog` },
    { name: r.brand.name, path: `${prefix}/brand/${r.brand.slug}` },
    { name: label, path: `${prefix}/brand/${r.brand.slug}/${r.model.slug}` },
    {
      name: r.partType.name,
      path: `${prefix}/brand/${r.brand.slug}/${r.model.slug}/${r.partType.slug}`,
    },
  ])

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(ld) }} />
      <SiteHeader locale={loc} />
      <CatalogView
        locale={loc}
        category={null}
        scope={{
          kind: 'partTypeModel',
          brandSlug: r.brand.slug as string,
          brandName: r.brand.name,
          modelSlug: r.model.slug as string,
          modelName: label,
          partTypeSlug: r.partType.slug,
          partTypeName: r.partType.name,
        }}
        search={search}
      />
      <Footer locale={loc} />
    </>
  )
}
