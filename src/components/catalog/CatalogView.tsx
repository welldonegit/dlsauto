import Link from 'next/link'

import { ProductCard } from '@/components/ProductCard'
import { JsonLd } from '@/components/seo/JsonLd'
import { Container } from '@/components/ui/layout'
import { MediaImage } from '@/components/ui/MediaImage'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { LIST_NAME } from '@/lib/analytics-lists'
import {
  getBrands,
  getCatalog,
  getCategoryTree,
  getModelsGroupedByBrand,
  type CatalogSort,
  getSpecValueTable,
} from '@/lib/data'
import { toProductCardData } from '@/lib/productCard'
import {
  catalogCarFilter,
  facetCountBySlug,
  partsLabel,
  railCategoryCount,
  railCategoryHref,
  railIsScoped,
} from '@/lib/rules'
import { itemListJsonLd } from '@/lib/seo/jsonld'
import type { Media, Model } from '@/payload-types'

import { CatalogFilters, type BrandOpt } from './CatalogFilters'
import { PageHeading } from '@/components/ui/SectionHeading'

/**
 * Catalog listing (DLSCatalog) — server component. Reads the filter params,
 * queries the data layer (products + category facets), and renders the
 * breadcrumbs, heading, category rail and the product grid inside the client
 * filter island. Filters are URL-driven (§8); the grid is server-rendered so
 * every filtered view is indexable. Sold products never appear (§5).
 */

const PAGE = 20

export type CatalogSearch = {
  brand?: string
  model?: string
  cat?: string | string[]
  pmin?: string
  pmax?: string
  side?: string | string[]
  cond?: string | string[]
  promo?: string
  vid?: string
  body?: string // 'pickup' | 'suv' | 'passenger' — home «на пікапи/позашляховики»
  sort?: string
  page?: string // 1-based page; the listing shows page*PAGE items (cumulative «Показати ще»)
}

const arr = (v: string | string[] | undefined): string[] =>
  v == null ? [] : Array.isArray(v) ? v : [v]
const num = (v: string | undefined, d: number) => {
  const n = v != null ? parseInt(v, 10) : NaN
  return Number.isFinite(n) ? n : d
}
/** Shown width of a category rail photo (STAGE_SPEED_20, measured 95 below 768, 125–193 above). */
const RAIL_PHOTO_SIZES = '(min-width: 768px) 200px, 96px'

const logoUrl = (m: number | Media | null | undefined): string | null =>
  m && typeof m === 'object' ? (m.url ?? null) : null

/**
 * Brand / model scope (DLSCatalog is reused for /brand/<brand> and
 * /brand/<brand>/<model> — §8 lists those URLs, and the export's brand/model
 * pickers all route to the catalog filtered by brand+model; there is no separate
 * brand-page export). A scope locks the Авто axis to the path and sets the
 * breadcrumbs / H1 / canonical, so the page always shows the car in its URL.
 */
export type CatalogScope =
  | { kind: 'brand'; brandSlug: string; brandName: string }
  | {
      kind: 'model'
      brandSlug: string
      brandName: string
      modelSlug: string
      modelName: string
    }
  | {
      // «Part type + model» landing (Stage 8c): brand + model locked by the path
      // and the listing is also filtered to one part type.
      kind: 'partTypeModel'
      brandSlug: string
      brandName: string
      modelSlug: string
      modelName: string
      partTypeSlug: string
      partTypeName: string
    }

export async function CatalogView({
  locale,
  category,
  scope = null,
  search,
}: {
  locale: Locale
  category: { slug: string; name: string } | null
  scope?: CatalogScope | null
  search: CatalogSearch
}) {
  const prefix = locale === 'uk' ? '' : '/ru'
  const dict = getDictionary(locale)
  const t = dict.catalog
  const basePath = scope
    ? scope.kind === 'partTypeModel'
      ? `${prefix}/brand/${scope.brandSlug}/${scope.modelSlug}/${scope.partTypeSlug}`
      : scope.kind === 'model'
        ? `${prefix}/brand/${scope.brandSlug}/${scope.modelSlug}`
        : `${prefix}/brand/${scope.brandSlug}`
    : category
      ? `${prefix}/catalog/${category.slug}`
      : `${prefix}/catalog`

  const PMIN = 100
  const PMAX = 120000
  // Unknown / retired values (the old `pop`, `popular`) fall back to the default
  // «спочатку нові» — no error, no redirect (owner 06.12).
  const sort = (
    ['new', 'cheap', 'exp'].includes(search.sort ?? '') ? search.sort : 'new'
  ) as CatalogSort
  const cats = [...new Set([...(category ? [category.slug] : []), ...arr(search.cat)])]
  const priceFrom = num(search.pmin, PMIN)
  const priceTo = num(search.pmax, PMAX)
  // Pagination is a 1-based page number in the URL (§8) so each deeper page is a
  // real, crawlable address with its own canonical. The grid stays cumulative
  // («Показати ще» keeps appending): page N shows the first N·PAGE items.
  const page = Math.max(1, num(search.page, 1))
  const shown = page * PAGE
  const video = search.vid === '1'

  const [brandsRaw, tree, modelsByBrand] = await Promise.all([
    getBrands(),
    getCategoryTree(locale),
    getModelsGroupedByBrand(locale),
  ])

  // Only brands that have models become Авто options (others open an empty Модель).
  const brands: BrandOpt[] = brandsRaw
    .filter((b) => b.slug && (modelsByBrand[b.slug as string]?.length ?? 0) > 0)
    .map((b) => ({ slug: b.slug as string, name: b.name }))

  // The selected car («моє авто», cookie) never filters the listing by itself
  // (owner 07.12): only an explicit Авто filter in the URL or a brand/model page
  // does — visible as a chip and removable. On a brand/model page the Авто axis
  // is fixed by the path and the Марка/Модель query is ignored for it.
  const { brand: effBrand, model: effModel } = catalogCarFilter({
    scope: scope
      ? {
          brandSlug: scope.brandSlug,
          modelSlug: scope.kind === 'brand' ? null : scope.modelSlug,
        }
      : null,
    brand: search.brand,
    model: search.model,
  })
  const effPartType = scope?.kind === 'partTypeModel' ? scope.partTypeSlug : undefined

  const bodyType =
    search.body === 'pickup' || search.body === 'suv' || search.body === 'passenger'
      ? search.body
      : undefined
  const { products, total, categoryFacets, conditionFacets, sideValues, hasVideo } =
    await getCatalog({
      categories: cats,
      partType: effPartType,
      brand: effBrand,
      model: effModel,
      body: bodyType,
      priceFrom: priceFrom > PMIN ? priceFrom : undefined,
      priceTo: priceTo < PMAX ? priceTo : undefined,
      sides: arr(search.side).filter((s) => s === 'left' || s === 'right') as ('left' | 'right')[],
      conditions: arr(search.cond),
      promo: search.promo === '1',
      video,
      sort,
      limit: shown,
      locale,
    })

  const logoByBrand = new Map(brandsRaw.map((b) => [b.id, logoUrl(b.logoMono)]))
  const specRu = await getSpecValueTable(locale)
  const cards = products.map((p) => {
    const data = toProductCardData(p, locale, () => null, specRu)
    // depth:1 leaves model.brand as an id — resolve the logo from the brand map.
    const model = p.model && typeof p.model === 'object' ? (p.model as Model) : null
    const brandId =
      model && model.brand != null
        ? typeof model.brand === 'object'
          ? model.brand.id
          : model.brand
        : null
    const brandLogo = brandId != null ? (logoByBrand.get(brandId) ?? null) : null
    return { ...data, brandLogo }
  })

  const facets = categoryFacets.map((f) => ({ value: f.slug, label: f.name, count: f.count }))
  // The category rail must match the filter facets whenever the listing is
  // narrowed to a brand/model — a brand/model page or an explicit Авто filter
  // (effBrand/effModel) — else the top cards show global totals that disagree
  // with the filter (owner 02.12; the cookie car no longer narrows, 07.12).
  // On the plain, un-narrowed catalog the rail keeps the global tree totals.
  // Both the rail and the filter read the same scoped `categoryFacets` here.
  const showRail = !category && !scope
  const railScoped = railIsScoped({ hasScope: !!scope, brand: effBrand, model: effModel })
  const railCounts = facetCountBySlug(categoryFacets)

  const h1 = scope
    ? scope.kind === 'partTypeModel'
      ? `${scope.partTypeName} ${scope.brandName} ${scope.modelName}`
      : scope.kind === 'model'
        ? `${scope.brandName} ${scope.modelName}`
        : scope.brandName
    : category
      ? category.name
      : t.title

  // ItemList schema for the shown listing (Stage 8b §3).
  const listItems = products.map((p) => ({
    name: p.name,
    path: `${prefix}/product/${p.slug ?? p.id}-${p.sku}`,
  }))

  return (
    <main className="dls-cat-page">
      {listItems.length ? <JsonLd data={itemListJsonLd(listItems)} /> : null}
      <Container>
        <nav aria-label={dict.common.breadcrumbs} className="dls-cat-page__crumbs">
          <Link href={`${prefix}/`} className="dls-cat-page__crumbLink">
            {dict.common.home}
          </Link>
          <span aria-hidden>/</span>
          {category || scope ? (
            <Link href={`${prefix}/catalog`} className="dls-cat-page__crumbLink">
              {t.crumb}
            </Link>
          ) : (
            <span aria-current="page">{t.crumb}</span>
          )}
          {scope ? (
            scope.kind === 'partTypeModel' ? (
              <>
                <span aria-hidden>/</span>
                <Link
                  href={`${prefix}/brand/${scope.brandSlug}`}
                  className="dls-cat-page__crumbLink"
                >
                  {scope.brandName}
                </Link>
                <span aria-hidden>/</span>
                <Link
                  href={`${prefix}/brand/${scope.brandSlug}/${scope.modelSlug}`}
                  className="dls-cat-page__crumbLink"
                >
                  {scope.modelName}
                </Link>
                <span aria-hidden>/</span>
                <span aria-current="page">{scope.partTypeName}</span>
              </>
            ) : scope.kind === 'model' ? (
              <>
                <span aria-hidden>/</span>
                <Link
                  href={`${prefix}/brand/${scope.brandSlug}`}
                  className="dls-cat-page__crumbLink"
                >
                  {scope.brandName}
                </Link>
                <span aria-hidden>/</span>
                <span aria-current="page">{scope.modelName}</span>
              </>
            ) : (
              <>
                <span aria-hidden>/</span>
                <span aria-current="page">{scope.brandName}</span>
              </>
            )
          ) : category ? (
            <>
              <span aria-hidden>/</span>
              <span aria-current="page">{category.name}</span>
            </>
          ) : null}
        </nav>
        <PageHeading className="dls-cat-page__h1">{h1}</PageHeading>
      </Container>

      {/* category rail — root /catalog only (deviation from the export DLSCatalog).
          Not on a category page (owner 06.12): the category is already chosen.
          Not on brand / model / part-type+model pages (owner 18.12): the card
          counted the brand's parts, its link opened the whole category. */}
      {!showRail ? null : (
        <Container>
          <div className="dls-cat-page__rail">
            {tree.map((c) => (
              <Link
                key={c.slug}
                href={railCategoryHref(prefix, c.slug, { brand: effBrand, model: effModel })}
                className="dls-cat-page__railCard"
              >
                <div className="dls-cat-page__railPhoto">
                  {c.photo && typeof c.photo === 'object' && c.photo.url ? (
                    // Sized by next/image to the shown width (STAGE_SPEED_20: the
                    // original PNG was 280–590 KB per tile); contained as before.
                    <MediaImage
                      media={c.photo}
                      size="card"
                      alt=""
                      sizes={RAIL_PHOTO_SIZES}
                      style={{ objectFit: 'contain' }}
                    />
                  ) : null}
                </div>
                <div className="dls-cat-page__railName">{c.name}</div>
                <div className="dls-cat-page__railCount">
                  {partsLabel(railCategoryCount(railScoped, c, railCounts), locale)}
                </div>
              </Link>
            ))}
          </div>
        </Container>
      )}

      <Container>
        <div className="dls-cat-page__body" data-rail={showRail ? 'true' : 'false'}>
          <CatalogFilters
            brands={brands}
            modelsByBrand={modelsByBrand}
            categoryFacets={facets}
            conditionValues={conditionFacets.map((f) => f.value)}

            sideValues={sideValues}
            basePath={basePath}
            categoryLocked={category?.slug ?? null}
            hasVideo={hasVideo}
            brandLocked={scope ? scope.brandSlug : null}
            modelLocked={
              scope?.kind === 'model' || scope?.kind === 'partTypeModel' ? scope.modelSlug : null
            }
            modelBasePath={scope?.kind === 'brand' ? `${prefix}/brand/${scope.brandSlug}` : null}
            current={{
              brand: effBrand ?? '',
              model: effModel ?? '',
              cats,
              priceFrom,
              priceTo,
              sides: arr(search.side),
              conds: arr(search.cond),
              promo: search.promo === '1',
              video,
              body: bodyType ?? '',
              sort,
            }}
          >
            {total > 0 ? (
              <>
                <div className="dls-cat-page__grid">
                  {cards.map((c) => (
                    <div key={c.id} className="dls-cat-page__cell">
                      <ProductCard data={c} listId="catalog" listName={LIST_NAME.catalog} />
                    </div>
                  ))}
                </div>
                <div className="dls-cat-page__more">
                  {shown < total ? (
                    <Link
                      href={`${basePath}?${buildPageQuery(search, page + 1)}`}
                      scroll={false}
                      className="dls-cat-page__moreBtn"
                    >
                      {t.more.replace('{n}', String(Math.min(PAGE, total - shown)))}
                    </Link>
                  ) : null}
                  <p className="dls-cat-page__shown">
                    {t.shown
                      .replace('{shown}', String(Math.min(shown, total)))
                      .replace('{total}', String(total))}
                  </p>
                </div>
              </>
            ) : (
              <div className="dls-cat-page__empty">
                <svg viewBox="0 0 24 24" aria-hidden className="dls-cat-page__emptyIcon">
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <p className="dls-cat-page__emptyTitle">{t.emptyTitle}</p>
                <p className="dls-cat-page__emptyText">{t.emptyText}</p>
                <div className="dls-cat-page__emptyActions">
                  <Link href={basePath} className="dls-cat-page__moreBtn">
                    {t.resetFilters}
                  </Link>
                  <Link href={`${prefix}/contacts`} className="dls-cat-page__emptyLink">
                    {t.askManager}
                  </Link>
                </div>
              </div>
            )}
          </CatalogFilters>
        </div>
      </Container>
    </main>
  )
}

function buildPageQuery(search: CatalogSearch, page: number): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(search)) {
    if (k === 'page') continue
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x))
    else if (v != null) p.set(k, v)
  }
  p.set('page', String(page))
  return p.toString()
}
