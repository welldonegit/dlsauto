import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'

import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { ProductView } from '@/components/product/ProductView'
import type { BrandOpt } from '@/components/product/ProductCarFit'
import { JsonLd } from '@/components/seo/JsonLd'
import { isLocale, type Locale } from '@/i18n/config'
import {
  getBrands,
  getModelsGroupedByBrand,
  getPartTypeModelCount,
  getPickupPoints,
  getProductByPreviousSku,
  getProductBySku,
  getRecoCandidates,
  getReviewsForProduct,
  getSeo,
  getSettings,
} from '@/lib/data'
import { productAutoDescription, richTextToText } from '@/lib/auto-description'
import { hasRichText, showManualDescription } from '@/lib/description'
import { breadcrumbJsonLd, coreMetadata } from '@/lib/meta'
import { relatedTypesOf, toReco } from '@/lib/reco'
import { availability } from '@/lib/rules'
import { comboState } from '@/lib/seo/combo'
import { productJsonLd } from '@/lib/seo/jsonld'
import { productMeta } from '@/lib/seo/templates'
import type { Brand, Category, Media, Model, PartType, Product } from '@/payload-types'

/**
 * Product page `/product/<slug>-<sku>` (§8). The SKU is the stable key; since both
 * slug and sku can contain hyphens, we resolve by trying the longest suffixes of
 * the path as the SKU. Sold/reserved parts keep a 200 (Р39); hidden ones 404.
 */

/** Resolve the product from `<slug>-<sku>` by matching the longest suffix that is a SKU. */
async function resolveProduct(slugSku: string, locale: Locale): Promise<Product | null> {
  const parts = slugSku.split('-')
  for (let i = 0; i < parts.length; i++) {
    const sku = parts.slice(i).join('-')
    const p = await getProductBySku(sku, locale)
    if (p) return p
  }
  return null
}

/** Resolve a product by one of its RETIRED SKUs, trying each suffix (Stage 8a §5). */
async function resolveByPreviousSku(slugSku: string, locale: Locale): Promise<Product | null> {
  const parts = slugSku.split('-')
  for (let i = 0; i < parts.length; i++) {
    const sku = parts.slice(i).join('-')
    const p = await getProductByPreviousSku(sku, locale)
    if (p) return p
  }
  return null
}

/** Canonical `<slug>-<sku>` path segment for a product. */
const canonicalSlugSku = (p: Product): string => `${p.slug ?? p.id}-${p.sku}`

/** Site logo — OG fallback for a product with no photo (never the placeholder). */
const SITE_OG_LOGO = '/images/welldone-logo.svg'

const logoColor = (m: number | Media | null | undefined): string | null =>
  m && typeof m === 'object' ? (m.url ?? null) : null

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slugSku: string }>
}): Promise<Metadata> {
  const { locale, slugSku } = await params
  if (!isLocale(locale)) return {}
  const loc = locale as Locale
  const product = await resolveProduct(slugSku, loc)
  if (!product) return {}
  const [seo, pickupPoints] = await Promise.all([getSeo(loc), getPickupPoints(loc)])
  const canonical = `/product/${product.slug ?? product.id}-${product.sku}`
  const sold =
    availability({
      status: product.status,
      quantity: product.quantity,
      inReserve: product.inReserve ?? 0,
    }) === 'sold'
  const m = productMeta(seo, product, { sold, pickupPoints })
  const mainPhoto = (product.photos ?? [])
    .map((ph) => (ph && typeof ph === 'object' ? (ph.sizes?.card?.url ?? ph.url ?? null) : null))
    .find((u): u is string => !!u)
  // No real photo → the placeholder is NOT emitted as the product image; the OG
  // card falls back to the site logo instead (client 02.12, task point 4).
  return coreMetadata({
    locale,
    path: canonical,
    title: m.title,
    description: m.description,
    image: mainPhoto ?? SITE_OG_LOGO,
  })
}

export default async function ProductRoutePage({
  params,
}: {
  params: Promise<{ locale: string; slugSku: string }>
}) {
  const { locale, slugSku } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const prefix = loc === 'uk' ? '' : '/ru'
  const product = await resolveProduct(slugSku, loc)
  if (!product) {
    // Old URL after a SKU change → 301 to the current address (Stage 8a §5).
    const prev = await resolveByPreviousSku(slugSku, loc)
    if (prev) permanentRedirect(`${prefix}/product/${canonicalSlugSku(prev)}`)
    notFound()
  }
  // Unify the address: a stale slug (or old SKU resolved above) 301s to canonical.
  if (slugSku !== canonicalSlugSku(product)) {
    permanentRedirect(`${prefix}/product/${canonicalSlugSku(product)}`)
  }

  // Targeted recommendation pool: only candidates the matchers can use —
  // same/related part type, or the car (donor / compatible model). Keeps the
  // cached object small (ADR 0006 2 MB limit) vs loading the whole catalog.
  const idOf = (v: unknown): number | null =>
    v == null ? null : typeof v === 'object' ? ((v as { id?: number }).id ?? null) : (v as number)
  const recoTarget = toReco(product)
  const recoIds = {
    partTypeIds: [
      ...(recoTarget.partTypeId > 0 ? [recoTarget.partTypeId] : []),
      ...relatedTypesOf(product).map((r) => r.typeId),
    ],
    modelIds: [
      ...(recoTarget.modelId != null ? [recoTarget.modelId] : []),
      ...recoTarget.alsoFitsIds,
    ],
    donorId: idOf(product.donor),
  }

  const [pool, brandsRaw, modelsByBrand, settings, reviews, seo, pickupPoints] = await Promise.all([
    getRecoCandidates(recoIds, loc),
    getBrands(),
    getModelsGroupedByBrand(loc),
    getSettings(loc),
    getReviewsForProduct(product.id),
    getSeo(loc),
    getPickupPoints(loc),
  ])

  const brands: BrandOpt[] = brandsRaw
    .filter((b) => b.slug && (modelsByBrand[b.slug as string]?.length ?? 0) > 0)
    .map((b) => ({ slug: b.slug as string, name: b.name }))
  const brandLogoById = new Map(brandsRaw.map((b) => [b.id, logoColor(b.logoColor)]))

  const category =
    product.category && typeof product.category === 'object' ? (product.category as Category) : null
  const cat = category && category.slug ? { slug: category.slug, name: category.name } : null

  const canonicalPath = `/product/${canonicalSlugSku(product)}`
  const avail = availability({
    status: product.status,
    quantity: product.quantity,
    inReserve: product.inReserve ?? 0,
  })

  // «Опис» built from the product data (owner 03.12): auto paragraph, then the
  // manual description only when the product opts in. The same text feeds the
  // schema.org `description` (the Prom text is no longer used there).
  const defaultCity = (pickupPoints.find((p) => p.isDefault) ?? pickupPoints[0])?.name ?? null
  const autoDescription = productAutoDescription(seo, product, {
    sold: avail === 'sold',
    cutoffHour: settings.dispatchCutoffHour ?? null,
    defaultCity,
  })
  const showManual = showManualDescription(
    product.showDescription,
    hasRichText(product.description),
  )
  const ldDescription = [autoDescription, showManual ? richTextToText(product.description) : '']
    .filter(Boolean)
    .join(' ')

  // «тип + модель» breadcrumb link — only when that landing page is indexable
  // (≥ COMBO_INDEX_MIN in stock, Stage 8c). Based on the product's primary model.
  const pModel =
    product.model && typeof product.model === 'object' ? (product.model as Model) : null
  const pType =
    product.partType && typeof product.partType === 'object' ? (product.partType as PartType) : null
  const pModelBrand =
    pModel?.brand && typeof pModel.brand === 'object' ? (pModel.brand as Brand) : null
  let typeModelCrumb: { name: string; href: string } | null = null
  if (pType?.slug && pModel?.slug && pModelBrand?.slug) {
    const comboCount = await getPartTypeModelCount(pType.slug, pModel.slug)
    if (comboState(comboCount) === 'index') {
      typeModelCrumb = {
        name: pType.name,
        href: `${prefix}/brand/${pModelBrand.slug}/${pModel.slug}/${pType.slug}`,
      }
    }
  }

  const crumbs = breadcrumbJsonLd([
    { name: 'Головна', path: `${prefix}/` },
    { name: 'Каталог', path: `${prefix}/catalog` },
    ...(cat ? [{ name: cat.name, path: `${prefix}/catalog/${cat.slug}` }] : []),
    ...(typeModelCrumb ? [{ name: typeModelCrumb.name, path: typeModelCrumb.href }] : []),
    { name: product.name, path: `${prefix}${canonicalPath}` },
  ])

  const productLd = productJsonLd({
    product,
    availability: avail,
    canonicalPath: `${prefix}${canonicalPath}`,
    description: ldDescription,
    reviews,
  })

  return (
    <>
      <JsonLd data={crumbs} />
      <JsonLd data={productLd} />
      <SiteHeader locale={loc} />
      <ProductView
        product={product}
        pool={pool}
        autoDescription={autoDescription}
        showManualDescription={showManual}
        category={cat}
        typeModelCrumb={typeModelCrumb}
        brands={brands}
        modelsByBrand={modelsByBrand}
        brandLogoById={brandLogoById}
        delivery={settings.delivery ?? null}
        prepaymentAmount={settings.payment?.prepayment?.amount ?? null}
        locale={loc}
      />
      <Footer locale={loc} />
    </>
  )
}
