import Link from 'next/link'

import { ContactForm } from '@/components/blocks/ContactForm'
import { NewArrivalsBlock } from '@/components/blocks/NewArrivalsBlock'
import { ProductCard } from '@/components/ProductCard'
import { SearchResultsTracker } from '@/components/search/SearchResultsTracker'
import { Container } from '@/components/ui/layout'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { LIST_NAME } from '@/lib/analytics-lists'
import {
  getBrands,
  getCategoryTree,
  getModelsGroupedByBrand,
  getSearchRef,
  getSearchResults,
  getSpecValueTable,
} from '@/lib/data'
import { parseQuery } from '@/lib/search/parse'
import { toProductCardData } from '@/lib/productCard'
import { partsLabel } from '@/lib/rules'
import type { Media, Model } from '@/payload-types'

import { CatalogFilters, type BrandOpt } from '../catalog/CatalogFilters'
import type { SearchSort } from '@/lib/search/order'
import { PageHeading } from '@/components/ui/SectionHeading'

/**
 * Search results page (DLSSearch) — the catalog listing with a search header
 * (breadcrumbs / H1 «Результати за запитом «q»» / found count / parse chips), the
 * «нічого не знайшли» empty card with the «Запитати про деталь» form, and
 * «Нові надходження» below when empty. The free text is parsed server-side into
 * brand/model/category/words/number which become the (removable) chips and the
 * query filters. Reuses the catalog filter island, product card and data layer.
 */

const PAGE = 20
const PMIN = 100
const PMAX = 120000

export type SearchSearch = {
  q?: string
  // catalog filter params (same contract as the catalog)
  brand?: string
  model?: string
  cat?: string | string[]
  pmin?: string
  pmax?: string
  side?: string | string[]
  cond?: string | string[]
  promo?: string
  vid?: string
  sort?: string
  shown?: string
  // parse-chip removals: exclude a parsed facet without touching q (H1 stays intact)
  xb?: string // exclude parsed brand
  xm?: string // exclude parsed model
  xcat?: string | string[] // exclude a parsed category slug
  xw?: string | string[] // exclude a parsed word
  xn?: string // exclude the parsed number
}

const arr = (v: string | string[] | undefined): string[] =>
  v == null ? [] : Array.isArray(v) ? v : [v]
const num = (v: string | undefined, d: number) => {
  const n = v != null ? parseInt(v, 10) : NaN
  return Number.isFinite(n) ? n : d
}
const logoUrl = (m: number | Media | null | undefined): string | null =>
  m && typeof m === 'object' ? (m.url ?? null) : null

/** Clone the current params, apply a patch, drop `shown`, return the /search href. */
function hrefWith(
  prefix: string,
  search: SearchSearch,
  patch: Record<string, string | string[] | null>,
): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(search)) {
    if (k === 'shown') continue
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x))
    else if (v != null) p.set(k, v)
  }
  for (const [k, v] of Object.entries(patch)) {
    p.delete(k)
    if (Array.isArray(v)) v.filter(Boolean).forEach((x) => p.append(k, x))
    else if (v != null && v !== '') p.set(k, v)
  }
  const qs = p.toString()
  return qs ? `${prefix}/search?${qs}` : `${prefix}/search`
}

export async function SearchView({ locale, search }: { locale: Locale; search: SearchSearch }) {
  const prefix = locale === 'uk' ? '' : '/ru'
  const dict = getDictionary(locale).search
  const cat = getDictionary(locale).catalog
  const q = (search.q ?? '').trim()

  const [ref, brandsRaw, tree, modelsByBrand] = await Promise.all([
    getSearchRef(locale),
    getBrands(),
    getCategoryTree(locale),
    getModelsGroupedByBrand(locale),
  ])
  const parsed = parseQuery(q, ref)

  // Effective facets: explicit aside params win; a parsed facet applies unless its
  // exclude flag is set (chip removal keeps q — and the H1 — intact).
  const xcat = arr(search.xcat)
  const xw = arr(search.xw).map((w) => w.toLowerCase())
  const effBrand = search.brand || (search.xb ? undefined : parsed.brandSlug)
  const effModel = search.model || (search.xm ? undefined : parsed.modelSlug)
  // All generations of an ambiguously-named model (two «Navara») — filter on the set.
  const effModels = search.model ? [search.model] : search.xm ? undefined : parsed.modelSlugs
  const parsedCat =
    parsed.categorySlug && !xcat.includes(parsed.categorySlug) ? [parsed.categorySlug] : []
  const effCats = [...new Set([...arr(search.cat), ...parsedCat])]
  const words = parsed.words.filter((w) => !xw.includes(w.toLowerCase()))
  const numberNorm = search.xn ? undefined : parsed.numberNorm
  const numberRaw = search.xn ? undefined : parsed.numberRaw

  const priceFrom = num(search.pmin, PMIN)
  const priceTo = num(search.pmax, PMAX)
  const shown = Math.max(PAGE, num(search.shown, PAGE))
  const video = search.vid === '1'
  const sort = (
    ['rel', 'new', 'cheap', 'exp'].includes(search.sort ?? '') ? search.sort : 'rel'
  ) as SearchSort

  const { products, total, categoryFacets, conditionFacets, sideValues, hasVideo, exactSoldIds } =
    await getSearchResults({
      locale,
      brand: effBrand,
      models: effModels,
      categories: effCats,
      priceFrom: priceFrom > PMIN ? priceFrom : undefined,
      priceTo: priceTo < PMAX ? priceTo : undefined,
      sides: arr(search.side).filter((s) => s === 'left' || s === 'right') as ('left' | 'right')[],
      conditions: arr(search.cond),
      promo: search.promo === '1',
      video,
      words,
      numberNorm,
      sort,
      limit: shown,
    })

  // exactSoldIds already float first in the ordered result (sold/reserved shown
  // with a status and the card's «Запитати аналог», §A6); the card derives that
  // from `status`/`availability`, so no extra per-card flag is needed.
  void exactSoldIds
  const logoByBrand = new Map(brandsRaw.map((b) => [b.id, logoUrl(b.logoMono)]))
  const specRu = await getSpecValueTable(locale)
  const cards = products.map((p) => {
    const data = toProductCardData(p, locale, () => null, specRu)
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

  const brands: BrandOpt[] = brandsRaw
    .filter((b) => b.slug && (modelsByBrand[b.slug as string]?.length ?? 0) > 0)
    .map((b) => ({ slug: b.slug as string, name: b.name }))
  const facets = categoryFacets.map((f) => ({ value: f.slug, label: f.name, count: f.count }))

  // ---- parse chips (DLSSearch «Розпізнано в запиті»), each removable via a Link ----
  const brandName = brands.find((b) => b.slug === effBrand)?.name ?? parsed.brandName ?? effBrand
  const modelName =
    (effModel && modelsByBrand[effBrand ?? '']?.find((m) => m.slug === effModel)?.name) ??
    parsed.modelName ??
    effModel
  const chips: { label: string; href: string }[] = []
  if (effBrand && effModel) {
    chips.push({
      label: `${brandName} ${modelName}`,
      href: hrefWith(prefix, search, { xb: '1', xm: '1', brand: null, model: null }),
    })
  } else if (effBrand) {
    chips.push({
      label: String(brandName),
      href: hrefWith(prefix, search, { xb: '1', brand: null }),
    })
  }
  for (const slug of effCats) {
    const label = facets.find((f) => f.value === slug)?.label ?? slug
    const href = arr(search.cat).includes(slug)
      ? hrefWith(prefix, search, { cat: arr(search.cat).filter((c) => c !== slug) })
      : hrefWith(prefix, search, { xcat: [...xcat, slug] })
    chips.push({ label, href })
  }
  if (priceFrom > PMIN || priceTo < PMAX) {
    const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
    const label =
      priceFrom > PMIN && priceTo < PMAX
        ? `${fmt(priceFrom)} – ${fmt(priceTo)} ₴`
        : priceFrom > PMIN
          ? cat.chipFrom.replace('{v}', fmt(priceFrom))
          : cat.chipTo.replace('{v}', fmt(priceTo))
    chips.push({ label, href: hrefWith(prefix, search, { pmin: null, pmax: null }) })
  }
  for (const w of words)
    chips.push({ label: w, href: hrefWith(prefix, search, { xw: [...xw, w] }) })
  if (numberRaw)
    chips.push({ label: `OEM ${numberRaw}…`, href: hrefWith(prefix, search, { xn: '1' }) })

  const h1 = `${dict.resultsFor} «${q}»`
  const hintCat = facets.find((f) => f.value === effCats[0])?.label ?? tree[0]?.name ?? ''

  return (
    <main className="dls-cat-page">
      <SearchResultsTracker q={q} count={total} />
      <Container>
        <nav aria-label={getDictionary(locale).common.breadcrumbs} className="dls-cat-page__crumbs">
          <Link href={`${prefix}/`} className="dls-cat-page__crumbLink">
            {getDictionary(locale).common.home}
          </Link>
          <span aria-hidden>/</span>
          <Link href={`${prefix}/catalog`} className="dls-cat-page__crumbLink">
            {getDictionary(locale).notFound.catalog}
          </Link>
          <span aria-hidden>/</span>
          <span aria-current="page">{dict.crumb}</span>
        </nav>
        <PageHeading className="dls-cat-page__h1">{h1}</PageHeading>
        {total > 0 ? (
          <p className="dls-search__count">
            {dict.found} {partsLabel(total, locale)}
          </p>
        ) : null}
        {chips.length > 0 ? (
          <div role="list" aria-label={dict.recognized} className="dls-search__chips">
            {chips.map((ch, i) => (
              <Link key={i} role="listitem" href={ch.href} className="dls-search__chip">
                <span className="dls-search__chipLabel">{ch.label}</span>
                <span className="dls-search__chipX" aria-hidden>
                  <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </span>
              </Link>
            ))}
          </div>
        ) : null}
      </Container>

      <Container>
        <div className="dls-cat-page__body">
          <CatalogFilters
            brands={brands}
            modelsByBrand={modelsByBrand}
            categoryFacets={facets}
            conditionValues={conditionFacets.map((f) => f.value)}

            sideValues={sideValues}
            basePath={`${prefix}/search`}
            categoryLocked={null}
            hasVideo={hasVideo}
            showChips={false}
            sortOpts={[
              { value: 'rel', label: dict.sortRel },
              { value: 'new', label: getDictionary(locale).sort.new },
              { value: 'cheap', label: getDictionary(locale).sort.cheap },
              { value: 'exp', label: getDictionary(locale).sort.exp },
            ]}
            current={{
              brand: effBrand ?? '',
              model: effModel ?? '',
              cats: effCats,
              priceFrom,
              priceTo,
              sides: arr(search.side),
              conds: arr(search.cond),
              promo: search.promo === '1',
              video,
              body: '',
              sort,
            }}
          >
            {total > 0 ? (
              <>
                <div className="dls-cat-page__grid">
                  {cards.map((c) => (
                    <div key={c.id} className="dls-cat-page__cell">
                      <ProductCard data={c} listId="search" listName={LIST_NAME.search} />
                    </div>
                  ))}
                </div>
                <div className="dls-cat-page__more">
                  {shown < total ? (
                    <Link
                      href={hrefWith(prefix, search, { shown: String(shown + PAGE) })}
                      scroll={false}
                      className="dls-cat-page__moreBtn"
                    >
                      {cat.more.replace('{n}', String(Math.min(PAGE, total - shown)))}
                    </Link>
                  ) : null}
                  <p className="dls-cat-page__shown">
                    {cat.shown
                      .replace('{shown}', String(Math.min(shown, total)))
                      .replace('{total}', String(total))}
                  </p>
                </div>
              </>
            ) : (
              <div className="dls-search__empty">
                <h2 className="dls-search__emptyTitle">
                  {dict.emptyPre} «{q}» {dict.emptyPost}
                </h2>
                <ol className="dls-search__hints">
                  <li className="dls-search__hint">
                    <span aria-hidden className="dls-search__hintNo">
                      1
                    </span>
                    <span>{dict.hint1}</span>
                  </li>
                  <li className="dls-search__hint">
                    <span aria-hidden className="dls-search__hintNo">
                      2
                    </span>
                    <span>{dict.hint2}</span>
                  </li>
                  <li className="dls-search__hint dls-search__hint--last">
                    <span aria-hidden className="dls-search__hintNo">
                      3
                    </span>
                    <span>
                      {dict.hint3Pre}{' '}
                      <Link href={`${prefix}/catalog`} className="dls-search__hintLink">
                        {hintCat}
                      </Link>{' '}
                      {dict.hint3Post}
                    </span>
                  </li>
                </ol>
                <div className="dls-search__ask">
                  <div className="dls-search__askCol">
                    <h3 className="dls-search__askHeading">{dict.askHeading}</h3>
                    <p className="dls-search__askText">{dict.askText}</p>
                  </div>
                  <div className="dls-search__askCol">
                    <ContactForm defaultWhat={q} form="search" query={q} />
                  </div>
                </div>
              </div>
            )}
          </CatalogFilters>
        </div>
      </Container>

      {total === 0 ? (
        <NewArrivalsBlock
          blockType="newArrivals"
          heading={dict.newArrivals}
          limit={15}
          locale={locale}
        />
      ) : null}
    </main>
  )
}
