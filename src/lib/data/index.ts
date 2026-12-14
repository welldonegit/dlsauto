import { sql } from '@payloadcms/db-postgres'
import type { Where } from 'payload'

import type { Locale } from '@/i18n/config'
import { getPayloadClient } from '@/lib/payload'
import {
  compareNewArrivals,
  IN_STOCK_WHERE,
  modelDisplayName,
  modelYears,
  autoFillOrder,
  partsLabel,
  vehicleTabItems,
  VISIBLE_WHERE,
} from '@/lib/rules'
import { type CachedCard, toCachedCard, toVehicleCardGroup } from '@/lib/productCard'
import { COMBO_INDEX_MIN } from '@/lib/seo/combo'
import { AUTO_FILL_LIMIT } from '@/payload/blocks'
import type {
  Brand,
  Category,
  Model,
  Page,
  PickupPoint,
  Product,
  Review,
  Setting,
  VacanciesPage,
  Vacancy,
} from '@/payload-types'

import { cachedRead } from './cache'
import { pageTag, productTag, TAG } from './revalidate'

/**
 * Typed data layer over the Payload Local API (DEV_CONTEXT §5). Reads are cached
 * with `unstable_cache` keyed by collection tags (via `cachedRead`, ./cache —
 * one call per render, defaults folded into the key); writes invalidate them through
 * the revalidation hooks in payload.config. Components never call Payload
 * directly — only these functions.
 */

// -------------------------------------------------------------- settings
export const getSettings = cachedRead(
  async (locale: Locale = 'uk'): Promise<Setting> => {
    const payload = await getPayloadClient()
    const settings = await payload.findGlobal({ slug: 'settings', locale, depth: 1 })
    // Never hand the monoPay signing key to pages/frontend (STAGE_MONOPAY). Local
    // API ignores field-level `access.read`, so strip it here explicitly.
    const { monopayWebhookPubKey: _k, monopayPubKeyFetchedAt: _f, ...safe } = settings
    return safe as Setting
  },
  ['settings'],
  { tags: [TAG.settings] },
  ['uk'],
)

// -------------------------------------------------------------- seo templates
export const getSeo = cachedRead(
  async (locale: Locale = 'uk'): Promise<Record<string, string | null>> => {
    const payload = await getPayloadClient()
    const doc = await payload.findGlobal({ slug: 'seo', locale, depth: 0 })
    return doc as unknown as Record<string, string | null>
  },
  ['seo'],
  { tags: [TAG.seo] },
  ['uk'],
)

// -------------------------------------------------------------- pickup points
export const getPickupPoints = cachedRead(
  async (locale: Locale = 'uk'): Promise<PickupPoint[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'pickup-points',
      locale,
      where: { published: { equals: true } },
      limit: 100,
      sort: 'createdAt',
      depth: 0,
    })
    return res.docs
  },
  ['pickup-points'],
  { tags: [TAG.pickupPoints] },
  ['uk'],
)

// -------------------------------------------------------------- brands
export const getBrands = cachedRead(
  async (): Promise<Brand[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'brands',
      where: { published: { equals: true } },
      limit: 100,
      depth: 1,
    })
    return res.docs
  },
  ['brands'],
  { tags: [TAG.brands] },
)

/** In-stock part counts per model id and per category id (the "N деталей" labels). */
export type InStockCounts = { byModel: Record<number, number>; byCategory: Record<number, number> }

/**
 * Every in-stock count the menus and model/category lists need, from ONE
 * grouped SQL query. It replaced one `count` query per model and per category —
 * 46 queries on every cold page via the mega-menu (STAGE_COLD_CACHE_21). A
 * `payload.find` of all ~1100 in-stock rows was measured slower (0.2–0.35 s of
 * per-document work) than those 46 counts, hence plain SQL here.
 *
 * The WHERE is `IN_STOCK_WHERE` written in SQL (`status = in_stock` AND
 * `quantity > 0` AND a public life cycle, DEV_CONTEXT §5 Р39, batch 26); `inStockCounts.test.ts` fails if
 * `IN_STOCK_WHERE` changes, pointing here. Counts by the main `model` (not
 * `alsoFits`) and `category`, as before.
 */
export const getInStockCounts = cachedRead(
  async (): Promise<InStockCounts> => {
    const payload = await getPayloadClient()
    const db = (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> }
      }
    ).drizzle
    const { rows } = await db.execute(sql`
      SELECT model_id, category_id, count(*)::int AS n
      FROM products
      WHERE status = 'in_stock' AND quantity > 0 AND lifecycle IN ('legacy', 'open')
      GROUP BY model_id, category_id`)
    return tallyGroupedCounts(
      rows.map((r) => ({
        model: r.model_id == null ? null : Number(r.model_id),
        category: r.category_id == null ? null : Number(r.category_id),
        n: Number(r.n),
      })),
    )
  },
  ['in-stock-counts'],
  { tags: [TAG.products] },
)

/** Fold (model, category, n) groups into per-model and per-category counts. */
export function tallyGroupedCounts(
  groups: { model: number | null; category: number | null; n: number }[],
): InStockCounts {
  const byModel: Record<number, number> = {}
  const byCategory: Record<number, number> = {}
  for (const g of groups) {
    if (g.model != null) byModel[g.model] = (byModel[g.model] ?? 0) + g.n
    if (g.category != null) byCategory[g.category] = (byCategory[g.category] ?? 0) + g.n
  }
  return { byModel, byCategory }
}

export type ModelWithCount = Model & { partsCount: number }

export const getModelsByBrand = cachedRead(
  async (brandSlug: string, locale: Locale = 'uk'): Promise<ModelWithCount[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'models',
      locale,
      where: { and: [{ 'brand.slug': { equals: brandSlug } }, { published: { equals: true } }] },
      limit: 100,
      depth: 1,
    })
    const counts = await getInStockCounts()
    return res.docs.map((m) => ({ ...m, partsCount: counts.byModel[m.id] ?? 0 }))
  },
  ['models-by-brand'],
  { tags: [TAG.models, TAG.products] },
  [undefined, 'uk'],
)

/** All models grouped by brand slug (slug + name only) — for catalog filter options. */
export const getModelsGroupedByBrand = cachedRead(
  async (locale: Locale = 'uk'): Promise<Record<string, { slug: string; name: string }[]>> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'models',
      locale,
      where: { published: { equals: true } },
      limit: 500,
      depth: 1, // brand → slug
      sort: '_order', // orderable collection → insertion order = seed order (ADR 007); `sortOrder` was dropped
    })
    const out: Record<string, { slug: string; name: string }[]> = {}
    for (const m of res.docs) {
      const brand = m.brand && typeof m.brand === 'object' ? m.brand : null
      const bslug = brand?.slug
      if (!bslug || !m.slug) continue
      ;(out[bslug] ??= []).push({ slug: m.slug, name: m.name })
    }
    return out
  },
  ['models-grouped'],
  { tags: [TAG.models] },
  ['uk'],
)

// -------------------------------------------------------------- categories
export type CategoryWithCount = Category & { partsCount: number }

export const getCategoryTree = cachedRead(
  async (locale: Locale = 'uk'): Promise<CategoryWithCount[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'categories',
      locale,
      where: { published: { equals: true } },
      limit: 100,
      depth: 1,
      sort: '_order', // orderable collection → insertion order = client's Р51 site order (seed)
    })
    const counts = await getInStockCounts()
    return res.docs.map((c) => ({ ...c, partsCount: counts.byCategory[c.id] ?? 0 }))
  },
  ['categories'],
  { tags: [TAG.categories, TAG.products] },
  ['uk'],
)

// -------------------------------------------------------------- products
export const getProduct = cachedRead(
  async (slug: string, locale: Locale = 'uk'): Promise<Product | null> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'products',
      locale,
      where: { and: [{ slug: { equals: slug } }, ...VISIBLE_WHERE] },
      limit: 1,
      depth: 2,
    })
    return res.docs[0] ?? null
  },
  ['product'],
  { tags: [TAG.products] },
  [undefined, 'uk'],
)

/** A single product by SKU (the stable key in /product/<slug>-<sku>), depth 2 for the
 * full page (model→brand, category, partType+relatedTypes, donor→model, photos, pickup).
 * Sold/reserved products still resolve (status 200, Р39); hidden ones do not. */
export const getProductBySku = cachedRead(
  async (sku: string, locale: Locale = 'uk'): Promise<Product | null> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'products',
      locale,
      where: { and: [{ sku: { equals: sku } }, ...VISIBLE_WHERE] },
      limit: 1,
      depth: 2,
    })
    return res.docs[0] ?? null
  },
  ['product-by-sku'],
  { tags: [TAG.products] },
  [undefined, 'uk'],
)

/** A product by one of its RETIRED SKUs (Stage 8a §5). Used to 301 an old
 * product URL to the current one after a SKU change. Hidden products never
 * resolve. depth 0 — the caller only needs slug + sku to build the redirect. */
export const getProductByPreviousSku = cachedRead(
  async (sku: string, locale: Locale = 'uk'): Promise<Product | null> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'products',
      locale,
      where: {
        and: [{ previousSkus: { in: [sku] } }, ...VISIBLE_WHERE],
      },
      limit: 1,
      depth: 0,
    })
    return res.docs[0] ?? null
  },
  ['product-by-previous-sku'],
  { tags: [TAG.products] },
  [undefined, 'uk'],
)

/** In-stock pool for the on-the-fly recommendations (DEV_CONTEXT §5, Р25). depth 1
 * populates partType (broad), model, category, donor, alsoFits as objects; reserved and
 * sold are excluded (never recommended, Р39). The matching functions run over this pool. */
/**
 * Candidate pool for a single product's recommendations (alternatives,
 * «З цим купують», «Ще з цього авто» — §12–13). Only what the matchers can
 * possibly use, selected in the DB (indexes: part_type / model / donor):
 *   - same or related part type (any model) — alternatives (OEM/cross) + boughtTogether;
 *   - same donor, or a model-compatible part (model/alsoFits ∩ the target's models)
 *     — «Ще з цього авто» and the model-based alternatives/fromSameCar fallback.
 * A superset of every candidate the pure matchers consider, so the output is
 * identical to scanning the whole catalog — but a few dozen rows instead of ~1360,
 * so the cached object stays well under Next's 2 MB unstable_cache limit (the full
 * catalog was ~5 MB → never cached → rebuilt on every product request).
 */
export const getRecoCandidates = cachedRead(
  async (
    opts: { partTypeIds: number[]; modelIds: number[]; donorId: number | null },
    locale: Locale = 'uk',
  ): Promise<Product[]> => {
    const or: Where[] = []
    if (opts.partTypeIds.length) or.push({ partType: { in: opts.partTypeIds } })
    if (opts.modelIds.length) {
      or.push({ model: { in: opts.modelIds } })
      or.push({ alsoFits: { in: opts.modelIds } })
    }
    if (opts.donorId != null) or.push({ donor: { equals: opts.donorId } })
    if (!or.length) return []
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'products',
      locale,
      where: { and: [...IN_STOCK_WHERE, { or }] },
      limit: 2000,
      depth: 1,
    })
    return res.docs
  },
  ['reco-candidates'],
  { tags: [TAG.products] },
  [undefined, 'uk'],
)

/**
 * The shared new-arrivals order (DEV_CONTEXT §5, owner 25.11): pinned-new →
 * parts with a `receivedAt` (newest arrival first) → the rest, newest by
 * `createdAt`. Used by the «Нові надходження» block and the «спочатку нові»
 * catalog sort, so both list the same parts in the same order.
 *
 * Two queries, not one `sort`: Postgres puts NULLs first on a DESC sort and
 * Payload has no `NULLS LAST`, so `-receivedAt` would rank the (many) parts with
 * no arrival date above the new ones. The head (pinned or dated) is ranked with
 * `compareNewArrivals`; the tail backfills by `-createdAt`. `base` must already
 * hold the availability clause (pinned only counts for available parts).
 */
async function findNewArrivalsFirst(
  base: Record<string, unknown>[],
  opts: { limit: number; locale: Locale; depth: number; select?: Record<string, true> },
): Promise<{ docs: Product[]; totalDocs: number }> {
  const payload = await getPayloadClient()
  const headWhere = {
    and: [...base, { or: [{ pinnedNew: { equals: true } }, { receivedAt: { exists: true } }] }],
  }
  const tailWhere = {
    and: [
      ...base,
      { or: [{ pinnedNew: { equals: false } }, { pinnedNew: { exists: false } }] },
      { receivedAt: { exists: false } },
    ],
  }
  const head = await payload.find({
    collection: 'products',
    locale: opts.locale,
    where: headWhere as Where,
    sort: ['-pinnedNew', '-receivedAt', '-createdAt'],
    limit: opts.limit,
    depth: opts.depth,

    ...(opts.select ? { select: opts.select as never } : {}),
  })
  const need = opts.limit - head.docs.length
  const tail = await payload.find({
    collection: 'products',
    locale: opts.locale,
    where: tailWhere as Where,
    sort: '-createdAt',
    limit: Math.max(need, 1),
    depth: opts.depth,

    ...(opts.select ? { select: opts.select as never } : {}),
  })
  const docs = [
    ...head.docs.slice().sort(compareNewArrivals),
    ...(need > 0 ? tail.docs.slice(0, need) : []),
  ]
  return { docs, totalDocs: head.totalDocs + tail.totalDocs }
}

/**
 * Product fields a card needs (`toProductCardData` + the new-arrivals order
 * `compareNewArrivals` + the block's category tab). Relations stay populated by
 * `depth`; at depth 1 `model.brand` is a bare id, which is all the card's logo
 * lookup needs (`cardBrandId`).
 */
const CARD_SELECT: Record<string, true> = {
  sku: true,
  slug: true,
  name: true,
  oem: true,
  price: true,
  discountPercent: true,
  model: true,
  alsoFits: true,
  warrantyDays: true,
  status: true,
  quantity: true,
  inReserve: true,
  featured: true,
  seasonalDecor: true,
  receivedAt: true,
  pinnedNew: true,
  createdAt: true,
  photos: true,
  pickupPoint: true,
  category: true,
  specValues: true,
  specs: true,
  conditionText: true,
  conditionLabel: true,
  description: true,
  showDescription: true,
}

export type NewArrivalCard = CachedCard & { cat: string }

/**
 * "Нові надходження" cards (DEV_CONTEXT §5, Р9). In-stock only (no
 * sold/reserved), in the shared new-arrivals order (`findNewArrivalsFirst`), up
 * to `limit`; `cat` is the category name for the block's tabs, which filter this
 * ordered list. Cached as finished card data, not product docs (2 MB limit, see
 * `CachedCard`); the brand logo is resolved by the caller (`withBrandLogo`).
 */
export const getNewArrivalCards = cachedRead(
  async (locale: Locale = 'uk', limit: number = 15): Promise<NewArrivalCard[]> => {
    const res = await findNewArrivalsFirst([...IN_STOCK_WHERE], {
      limit,
      locale,
      depth: 1, // model (brand id), alsoFits, category, photos, pickup point
      select: CARD_SELECT,
    })
    return res.docs.map((p) => {
      const cat = p.category && typeof p.category === 'object' ? p.category : null
      return { ...toCachedCard(p, locale), cat: cat?.name ?? '' }
    })
  },
  ['new-arrival-cards'],
  { tags: [TAG.products] },
  ['uk', 15],
)

/**
 * «Акції» menu item gate (owner 06.12): true when at least one part is in stock
 * (`IN_STOCK_WHERE`) with a discount (`discountPercent > 0`) — the same set the
 * `?promo=1` catalog lists. Tagged `products`, so setting or clearing a discount
 * in the admin shows / hides the item on the very next request.
 */
export const getHasPromo = cachedRead(
  async (): Promise<boolean> => {
    const payload = await getPayloadClient()
    const res = await payload.count({
      collection: 'products',
      where: { and: [...IN_STOCK_WHERE, { discountPercent: { greater_than: 0 } }] },
    })
    return res.totalDocs > 0
  },
  ['has-promo'],
  { tags: [TAG.products] },
)

export type VehicleCardGroup = {
  key: string // model slug (id as fallback) — the tab key
  label: string // "Name 2006–2012"
  brandId: number | null // tab logo, resolved by the caller from getBrands
  /** The model's parts in stock (IN_STOCK_WHERE, model = tab) — the number next to the tab. */
  count: number
  cards: CachedCard[]
}

/** A relation's id whether populated or not. */
function relId(v: number | { id: number } | null | undefined): number | null {
  return v == null ? null : typeof v === 'object' ? v.id : v
}

/**
 * The «Запчастини на пікапи / позашляховики» tabs (DEV_CONTEXT §5): published
 * models of a body type that have in-stock parts, each with its cards — the
 * block's pinned parts of that model first (in `pinned` order), then the
 * automatic fill (with photo first, each newest first), up to `limit` (rule:
 * `vehicleTabItems`). `pinned` (product ids) and `limit` are the block's fields
 * and part of the cache key, so a block edit in the admin (`pages` reset → new
 * page → new key) is shown on the very next request. Cached as finished card
 * data, not depth-2 product docs: the SUV block's docs were 1.86 M chars, over
 * Next's 2 MB `unstable_cache` limit, so they were never cached and the home
 * page rebuilt them on every request (render audit 06.12).
 */
export const getVehicleCards = cachedRead(
  async (
    bodyType: 'pickup' | 'suv',
    locale: Locale = 'uk',
    limit: number = AUTO_FILL_LIMIT.default,
    pinnedIds: number[] = [],
  ): Promise<VehicleCardGroup[]> => {
    const payload = await getPayloadClient()
    const [models, pinnedRes] = await Promise.all([
      payload.find({
        collection: 'models',
        locale,
        where: { and: [{ bodyType: { equals: bodyType } }, { published: { equals: true } }] },
        limit: 100,
        depth: 0, // the tab needs the brand id only
      }),
      pinnedIds.length
        ? payload.find({
            collection: 'products',
            locale,
            where: { and: [{ id: { in: pinnedIds } }, ...IN_STOCK_WHERE] },
            limit: pinnedIds.length,
            pagination: false,
            depth: 1,
            select: CARD_SELECT as never,
          })
        : null,
    ])
    const pinned = ((pinnedRes?.docs ?? []) as Product[]).map((p) => ({
      item: p,
      modelId: relId(p.model),
    }))
    const auto = await Promise.all(
      models.docs.map(async (model) => {
        // Enough to fill the tab even if every pin of this model is also a candidate.
        const pinsHere = pinned.filter((p) => p.modelId === model.id).length
        // Fill order (owner 07.12): with photo, then without, each `-createdAt`.
        const part = (photo: boolean) =>
          payload.find({
            collection: 'products',
            locale,
            where: {
              and: [
                { model: { equals: model.id } },
                ...IN_STOCK_WHERE,
                { photos: { exists: photo } },
              ],
            },
            sort: '-createdAt',
            limit: limit + pinsHere,
            depth: 1,
            select: CARD_SELECT as never,
          })
        const [withPhoto, noPhoto] = await Promise.all([part(true), part(false)])
        const auto = autoFillOrder(
          [...withPhoto.docs, ...noPhoto.docs] as Product[],
          (p) => (p.photos?.length ?? 0) > 0,
          (p) => p.createdAt,
        )
        return { id: model.id, inStock: withPhoto.totalDocs + noPhoto.totalDocs, auto }
      }),
    )
    const tabs = vehicleTabItems({ models: auto, pinnedIds, pinned, limit })
    const byId = new Map(models.docs.map((m) => [m.id, m]))
    return tabs.map((t) => ({
      ...toVehicleCardGroup(byId.get(t.modelId)!, t.items, locale),
      count: t.inStock,
    }))
  },
  ['vehicle-cards'],
  { tags: [TAG.models, TAG.products] },
  [undefined, 'uk', AUTO_FILL_LIMIT.default, []],
)

// -------------------------------------------------------------- catalog
// No «За популярністю» until sales data exists (owner 06.12, back at stage 7).
export type CatalogSort = 'new' | 'cheap' | 'exp'
export type CatalogParams = {
  categories?: string[] // category slugs (path category + checkbox selection)
  partType?: string // part type slug («тип + модель» landing, Stage 8c)
  brand?: string
  model?: string
  models?: string[] // several model slugs (ambiguous model name → all its generations, /search)
  body?: 'pickup' | 'suv' | 'passenger' // vehicle body type (home «на пікапи/позашляховики»)
  priceFrom?: number
  priceTo?: number
  warranty?: number[] // 14 / 30 / 60
  sides?: ('left' | 'right')[]
  conditions?: string[] // conditionLabel values
  promo?: boolean
  video?: boolean // "З відео перевірки" — a video among the product photos
  sort?: CatalogSort
  limit?: number // = shown (page * PAGE)
  locale?: Locale
}
export type CatalogFacet = { slug: string; name: string; count: number }
/** In-stock count per `conditionLabel` value in the current results (only values with products). */
export type ConditionFacet = { value: string; count: number }
export type CatalogResult = {
  products: Product[]
  total: number
  categoryFacets: CatalogFacet[]
  /**
   * «Стан» facet (owner 07.12): products per condition among the current results
   * with every filter except «Стан» itself — the same rule as the category facet,
   * which leaves out its own group. Only values that have products.
   */
  conditionFacets: ConditionFacet[]
  /** «Гарантія» values (days as strings) with products, over every filter except «Гарантія» (owner 07.12). */
  warrantyValues: string[]
  /** «Сторона» values (`left`/`right`) with products, over every filter except «Сторона» (owner 07.12). */
  sideValues: string[]
  /** Any product in the base set has an inspection video → show the «З відео перевірки» facet. */
  hasVideo: boolean
}

/** Plain DB sorts. `new` (the default) is the shared new-arrivals order — findNewArrivalsFirst. */
export const SORT_MAP: Record<Exclude<CatalogSort, 'new'>, string> = {
  cheap: 'price',
  exp: '-price',
}

const SIDE_POSITIONS: Record<'left' | 'right', string[]> = {
  left: ['front-left', 'rear-left', 'left'],
  right: ['front-right', 'rear-right', 'right'],
}

/** True when any photo is a video (mp4) — the "З відео перевірки" signal (no stored field). */
export function hasVideoPhoto(
  photos: (number | { mimeType?: string | null } | null)[] | null | undefined,
): boolean {
  return (photos ?? []).some(
    (ph) => ph != null && typeof ph === 'object' && !!ph.mimeType?.startsWith('video/'),
  )
}

/** `left`/`right` for a product position, or null when the position has no side. */
export function sideOfPosition(position: string | null | undefined): 'left' | 'right' | null {
  if (!position) return null
  if (SIDE_POSITIONS.left.includes(position)) return 'left'
  if (SIDE_POSITIONS.right.includes(position)) return 'right'
  return null
}

/**
 * Facet (brand/model/body/price/warranty/side/condition/promo) `where` clauses,
 * WITHOUT availability and WITHOUT the category filter (category is layered on
 * for facet counting). Shared by the catalog and the search results page.
 */
export function facetClauses(p: Omit<CatalogParams, 'sort'>): Record<string, unknown>[] {
  const and: Record<string, unknown>[] = []
  if (p.models?.length) {
    and.push({
      or: [{ 'model.slug': { in: p.models } }, { 'alsoFits.slug': { in: p.models } }],
    })
  } else if (p.model) {
    and.push({
      or: [{ 'model.slug': { equals: p.model } }, { 'alsoFits.slug': { equals: p.model } }],
    })
  } else if (p.brand) {
    and.push({ 'model.brand.slug': { equals: p.brand } })
  }
  if (p.partType) and.push({ 'partType.slug': { equals: p.partType } })
  if (p.body) and.push({ 'model.bodyType': { equals: p.body } })
  if (p.priceFrom != null) and.push({ price: { greater_than_equal: p.priceFrom } })
  if (p.priceTo != null) and.push({ price: { less_than_equal: p.priceTo } })
  if (p.warranty?.length) and.push({ warrantyDays: { in: p.warranty } })
  if (p.sides?.length) {
    and.push({ position: { in: p.sides.flatMap((s) => SIDE_POSITIONS[s]) } })
  }
  if (p.conditions?.length) and.push({ conditionLabel: { in: p.conditions } })
  if (p.promo) and.push({ discountPercent: { greater_than: 0 } })
  return and
}

/** Build the product `where` (minus the category filter, which is layered on for facets). */
function catalogWhere(p: CatalogParams): Record<string, unknown>[] {
  return [...IN_STOCK_WHERE, ...facetClauses(p)]
}

export type FacetPassDoc = {
  id: number
  category?: number | { id: number } | null
  photos?: (number | { id: number } | null)[] | null
  conditionLabel?: string | null
  warrantyDays?: number | null
  position?: string | null
}

/** Narrowing the facet pass leaves off its query (each facet drops only its own group). */
export type FacetPassFilters = {
  conditions?: string[] // «Стан» values
  warranty?: number[] // «Гарантія» days
  sides?: ('left' | 'right')[] // «Сторона»
  categoryIds?: ReadonlySet<number> | null // selected categories — narrows every facet but the category one
  video?: boolean // «З відео перевірки» — narrows every facet (owner 07.12: the category counts too)
}

/** Which in-memory facet filters a product passes (each facet then skips only its own). */
export function facetPassChecks(
  d: Pick<FacetPassDoc, 'conditionLabel' | 'warrantyDays' | 'position'>,
  filters: Pick<FacetPassFilters, 'conditions' | 'warranty' | 'sides'>,
): { cond: boolean; warr: boolean; side: boolean } {
  const conds = filters.conditions?.length ? filters.conditions : null
  const warr = filters.warranty?.length ? filters.warranty : null
  const sides = filters.sides?.length ? filters.sides : null
  const side = sideOfPosition(d.position)
  return {
    cond: !conds || (d.conditionLabel != null && conds.includes(d.conditionLabel)),
    warr: !warr || (d.warrantyDays != null && warr.includes(d.warrantyDays)),
    side: !sides || (side != null && sides.includes(side)),
  }
}

/** Adds one product to the «Стан»/«Гарантія»/«Сторона» counts, each over every OTHER filter. */
export function countAttrFacets(
  d: Pick<FacetPassDoc, 'conditionLabel' | 'warrantyDays' | 'position'>,
  ok: { cond: boolean; warr: boolean; side: boolean },
  counts: AttrFacetCounts,
): void {
  const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  if (ok.warr && ok.side && d.conditionLabel) inc(counts.conditionCounts, d.conditionLabel)
  if (ok.cond && ok.side && d.warrantyDays != null)
    inc(counts.warrantyCounts, String(d.warrantyDays))
  const side = sideOfPosition(d.position)
  if (ok.cond && ok.warr && side) inc(counts.sideCounts, side)
}

export type AttrFacetCounts = {
  conditionCounts: Map<string, number>
  warrantyCounts: Map<string, number>
  sideCounts: Map<string, number>
}

/**
 * Category facet counts, the ids of products with an inspection video and the
 * «Стан»/«Гарантія»/«Сторона» counts, from one base pass (ids only) that carries
 * every filter except category, video, «Стан», «Гарантія» and «Сторона». A
 * product has a video when one of its photo media ids is a video
 * (`videoMediaIds`) — the same rule as `hasVideoPhoto` on populated photos. Each
 * facet counts the products that pass every OTHER filter: categories over the
 * video + «Стан» + «Гарантія» + «Сторона» selection, each attribute facet over
 * the category + video selection and the other two attributes. The video set
 * passes the three attribute filters (the listing it restricts does too).
 */
export function catalogFacetPass(
  docs: FacetPassDoc[],
  videoMediaIds: ReadonlySet<number>,
  filters: FacetPassFilters = {},
): { facetMap: Map<number, number>; videoIds: number[] } & AttrFacetCounts {
  const catIds = filters.categoryIds ?? null
  const facetMap = new Map<number, number>()
  const videoIds: number[] = []
  const counts: AttrFacetCounts = {
    conditionCounts: new Map(),
    warrantyCounts: new Map(),
    sideCounts: new Map(),
  }
  for (const d of docs) {
    const c = typeof d.category === 'object' ? d.category?.id : d.category
    const hasVideo = (d.photos ?? []).some((ph) => {
      const id = ph != null && typeof ph === 'object' ? ph.id : ph
      return id != null && videoMediaIds.has(id)
    })
    const ok = facetPassChecks(d, filters)
    const passesAttrs = ok.cond && ok.warr && ok.side
    const passesVideo = !filters.video || hasVideo
    if (passesAttrs) {
      if (c != null && passesVideo) facetMap.set(c, (facetMap.get(c) ?? 0) + 1)
      if (hasVideo) videoIds.push(d.id)
    }
    const passesCat = !catIds || (c != null && catIds.has(c))
    if (passesCat && passesVideo) countAttrFacets(d, ok, counts)
  }
  return { facetMap, videoIds, ...counts }
}

/** Condition counts → facet list (only values with products), in a stable order. */
export function toConditionFacets(counts: ReadonlyMap<string, number>): ConditionFacet[] {
  return [...counts.entries()]
    .filter(([, n]) => n > 0)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => a.value.localeCompare(b.value))
}

/** Values with products (count > 0), for the «Гарантія»/«Сторона» groups. */
export function facetValues(counts: ReadonlyMap<string, number>): string[] {
  return [...counts.entries()].filter(([, n]) => n > 0).map(([v]) => v)
}

/** Ids of all video media (mp4 among product photos, Р14) — a handful of rows. */
async function getVideoMediaIds(): Promise<number[]> {
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'media',
    where: { mimeType: { like: 'video/' } },
    depth: 0,
    pagination: false,
    select: { mimeType: true } as never,
  })
  // `like` is a substring match; keep exactly what hasVideoPhoto counts.
  return (res.docs as { id: number; mimeType?: string | null }[])
    .filter((m) => !!m.mimeType?.startsWith('video/'))
    .map((m) => m.id)
}

export const getCatalog = cachedRead(
  async (p: CatalogParams): Promise<CatalogResult> => {
    const payload = await getPayloadClient()
    const locale = p.locale ?? 'uk'
    const baseAnd = catalogWhere(p)
    const limit = p.limit ?? 20

    // One pass over the base-filtered set (no category, video or «Стан» filter)
    // gives the category and «Стан» facet counts in memory — far cheaper than a
    // count query per value — and the set of products that carry an inspection
    // video. Video lives as an mp4 among `photos` (no queryable field, Р14). The
    // pass reads ids only (depth 0): populating every photo of ~1100 parts was
    // most of a cold catalog request (render audit 06.12, 1.4 s); the video media
    // ids come from one small query.
    const facetAnd = [
      ...IN_STOCK_WHERE,
      ...facetClauses({ ...p, conditions: undefined, warranty: undefined, sides: undefined }),
    ]
    const [baseList, videoMedia, cats] = await Promise.all([
      payload.find({
        collection: 'products',
        where: { and: facetAnd } as never,
        depth: 0,
        limit: 5000,
        select: {
          category: true,
          photos: true,
          conditionLabel: true,
          warrantyDays: true,
          position: true,
        } as never,
      }),
      getVideoMediaIds(),
      payload.find({
        collection: 'categories',
        locale,
        where: { published: { equals: true } },
        depth: 0,
        limit: 100,
        sort: '_order', // orderable collection → insertion order = client's Р51 site order (rail)
      }),
    ])
    const selectedCats = p.categories?.length ? new Set(p.categories) : null
    const { facetMap, videoIds, conditionCounts, warrantyCounts, sideCounts } = catalogFacetPass(
      baseList.docs as FacetPassDoc[],
      new Set(videoMedia),
      {
        conditions: p.conditions,
        warranty: p.warranty,
        sides: p.sides,
        categoryIds: selectedCats
          ? new Set(
              cats.docs
                .filter((c) => selectedCats.has(c.slug as string))
                .map((c) => c.id as number),
            )
          : null,
        video: p.video,
      },
    )
    const hasVideo = videoIds.length > 0
    const categoryFacets = cats.docs.map((c) => ({
      slug: c.slug as string,
      name: c.name,
      count: facetMap.get(c.id as number) ?? 0,
    }))
    const conditionFacets = toConditionFacets(conditionCounts)
    const warrantyValues = facetValues(warrantyCounts)
    const sideValues = facetValues(sideCounts)

    // The page itself (category + video filters layered on the base), depth 1 for
    // rendering. The video filter restricts to the ids found to carry a video.
    const listAnd: Record<string, unknown>[] = [...baseAnd]
    if (p.categories?.length) listAnd.push({ 'category.slug': { in: p.categories } })
    if (p.video) listAnd.push({ id: { in: videoIds } })
    // «спочатку нові» = the shared new-arrivals order (two queries, see
    // findNewArrivalsFirst); the other sorts are a plain DB sort.
    const sort = p.sort ?? 'new'
    const res =
      sort === 'new'
        ? await findNewArrivalsFirst(listAnd, { limit, locale, depth: 1 })
        : await payload.find({
            collection: 'products',
            locale,
            where: { and: listAnd } as never,
            sort: SORT_MAP[sort],
            limit,
            depth: 1, // model/category/photos/pickup/alsoFits as objects; brand id via a map
          })

    return {
      products: res.docs,
      total: res.totalDocs,
      categoryFacets,
      conditionFacets,
      warrantyValues,
      sideValues,
      hasVideo,
    }
  },
  ['catalog'],
  { tags: [TAG.products, TAG.categories] },
)

export const getProductsByModel = cachedRead(
  async (modelSlug: string, locale: Locale = 'uk', limit: number = 24): Promise<Product[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'products',
      locale,
      where: {
        and: [{ 'model.slug': { equals: modelSlug } }, ...IN_STOCK_WHERE],
      },
      limit,
      depth: 1,
    })
    return res.docs
  },
  ['products-by-model'],
  { tags: [TAG.products] },
  [undefined, 'uk', 24],
)

// -------------------------------------------------- part type + model (Stage 8c)
export type PartTypeLite = { id: number; name: string; slug: string }

/** Resolve a part type by its slug (for the «тип + модель» landing page). */
export const getPartTypeBySlug = cachedRead(
  async (slug: string, locale: Locale = 'uk'): Promise<PartTypeLite | null> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'part-types',
      locale,
      where: { slug: { equals: slug } },
      limit: 1,
      depth: 0,
    })
    const pt = res.docs[0]
    return pt?.slug ? { id: pt.id, name: pt.name, slug: pt.slug } : null
  },
  ['part-type-by-slug'],
  { tags: [TAG.partTypes] },
  [undefined, 'uk'],
)

/** In-stock count for a (part type, model-or-alsoFits) combo — drives the state. */
export const getPartTypeModelCount = cachedRead(
  async (partTypeSlug: string, modelSlug: string): Promise<number> => {
    const payload = await getPayloadClient()
    const res = await payload.count({
      collection: 'products',
      where: {
        and: [
          { 'partType.slug': { equals: partTypeSlug } },
          {
            or: [
              { 'model.slug': { equals: modelSlug } },
              { 'alsoFits.slug': { equals: modelSlug } },
            ],
          },
          ...IN_STOCK_WHERE,
        ],
      } as Where,
    })
    return res.totalDocs
  },
  ['part-type-model-count'],
  { tags: [TAG.products] },
)

export type SitemapCombo = {
  brandSlug: string
  modelSlug: string
  partTypeSlug: string
  updatedAt: string
}

/**
 * Enumerate indexable «тип + модель» combos for the sitemap (Stage 8c): in-stock
 * products aggregated over (partType) × (primary model + alsoFits), kept only
 * when the count reaches COMBO_INDEX_MIN. The model's own brand forms the URL.
 */
export const getSitemapPartTypeModels = cachedRead(
  async (): Promise<SitemapCombo[]> => {
    const payload = await getPayloadClient()
    const models = await payload.find({
      collection: 'models',
      where: { published: { equals: true } },
      depth: 1,
      limit: 5000,
      select: { slug: true, brand: true } as never,
    })
    const brandOfModel = new Map<string, string>()
    for (const m of models.docs as {
      slug?: string | null
      brand?: { slug?: string | null } | number | null
    }[]) {
      const b = m.brand && typeof m.brand === 'object' ? (m.brand.slug ?? null) : null
      if (m.slug && b) brandOfModel.set(m.slug, b)
    }

    const prods = await payload.find({
      collection: 'products',
      where: { and: [...IN_STOCK_WHERE] },
      depth: 1,
      limit: 100000,
      select: { partType: true, model: true, alsoFits: true, updatedAt: true } as never,
    })
    const agg = new Map<string, SitemapCombo & { n: number }>()
    for (const p of prods.docs as {
      partType?: { slug?: string | null } | number | null
      model?: { slug?: string | null } | number | null
      alsoFits?: ({ slug?: string | null } | number)[] | null
      updatedAt?: string | null
    }[]) {
      const ptSlug = p.partType && typeof p.partType === 'object' ? (p.partType.slug ?? null) : null
      if (!ptSlug) continue
      const modelSlugs = new Set<string>()
      if (p.model && typeof p.model === 'object' && p.model.slug) modelSlugs.add(p.model.slug)
      for (const a of p.alsoFits ?? [])
        if (a && typeof a === 'object' && a.slug) modelSlugs.add(a.slug)
      const upd = p.updatedAt ?? new Date(0).toISOString()
      for (const ms of modelSlugs) {
        const brandSlug = brandOfModel.get(ms)
        if (!brandSlug) continue
        const key = `${ptSlug}|${ms}`
        const cur = agg.get(key)
        if (cur) {
          cur.n += 1
          if (upd > cur.updatedAt) cur.updatedAt = upd
        } else {
          agg.set(key, { brandSlug, modelSlug: ms, partTypeSlug: ptSlug, updatedAt: upd, n: 1 })
        }
      }
    }
    return [...agg.values()]
      .filter((c) => c.n >= COMBO_INDEX_MIN)
      .map((c) => ({
        brandSlug: c.brandSlug,
        modelSlug: c.modelSlug,
        partTypeSlug: c.partTypeSlug,
        updatedAt: c.updatedAt,
      }))
  },
  ['sitemap-part-type-models'],
  { tags: [TAG.products] },
)

// -------------------------------------------------------------- pages
export const getPage = cachedRead(
  async (slug: string, locale: Locale = 'uk'): Promise<Page | null> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'pages',
      locale,
      where: { and: [{ slug: { equals: slug } }, { published: { equals: true } }] },
      limit: 1,
      depth: 2,
    })
    return res.docs[0] ?? null
  },
  ['page'],
  { tags: [TAG.pages] },
  [undefined, 'uk'],
)

// -------------------------------------------------------------- sitemap
export type SitemapProduct = { slug: string; sku: string; updatedAt: string }
export type SitemapPage = { slug: string; updatedAt: string }
export type SitemapModel = { brandSlug: string; slug: string; updatedAt: string }

/** Reserved page slugs never served as standalone pages (Stage 8a §5): `home`
 * is the `/` route, `404` is handled by not-found.tsx — both excluded from the
 * sitemap and 404'd by the catch-all. */
export const RESERVED_PAGE_SLUGS = new Set(['home', '404'])

/**
 * Products for the sitemap (Stage 8a §3): everything indexable — in-stock AND
 * sold (sold pages live on, Р39) — but never hidden or still-in-review
 * (`needsReview`, imported drafts). `select`-trimmed; sorted by id so the
 * generateSitemaps shards are stable. Cached on the products tag like every
 * other read, so an admin edit / stock webhook refreshes the sitemap too.
 */
export const getSitemapProducts = cachedRead(
  async (): Promise<SitemapProduct[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'products',
      where: {
        and: [...VISIBLE_WHERE, { needsReview: { not_equals: true } }],
      },
      sort: 'id',
      limit: 100000,
      depth: 0,
      select: { slug: true, sku: true, updatedAt: true } as never,
    })
    const docs = res.docs as {
      id: number
      slug?: string | null
      sku?: string | null
      updatedAt?: string | null
    }[]
    return docs
      .filter((d): d is typeof d & { sku: string } => !!d.sku)
      .map((d) => ({
        slug: d.slug ?? String(d.id),
        sku: d.sku,
        updatedAt: d.updatedAt ?? new Date(0).toISOString(),
      }))
  },
  ['sitemap-products'],
  { tags: [TAG.products] },
)

/** Published CMS pages for the sitemap, minus the reserved slugs (home, 404). */
export const getSitemapPages = cachedRead(
  async (): Promise<SitemapPage[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'pages',
      where: { published: { equals: true } },
      limit: 1000,
      depth: 0,
      select: { slug: true, updatedAt: true } as never,
    })
    const docs = res.docs as { slug?: string | null; updatedAt?: string | null }[]
    return docs
      .filter((d): d is { slug: string; updatedAt?: string | null } => !!d.slug)
      .filter((d) => !RESERVED_PAGE_SLUGS.has(d.slug))
      .map((d) => ({ slug: d.slug, updatedAt: d.updatedAt ?? new Date(0).toISOString() }))
  },
  ['sitemap-pages'],
  { tags: [TAG.pages] },
)

/** Published models with their brand slug for the sitemap `/brand/<b>/<m>` URLs. */
export const getSitemapModels = cachedRead(
  async (): Promise<SitemapModel[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'models',
      where: { published: { equals: true } },
      limit: 5000,
      depth: 1, // brand → slug
      select: { slug: true, brand: true, updatedAt: true } as never,
    })
    const docs = res.docs as {
      slug?: string | null
      brand?: number | { slug?: string | null } | null
      updatedAt?: string | null
    }[]
    const out: SitemapModel[] = []
    for (const m of docs) {
      const brand = m.brand && typeof m.brand === 'object' ? m.brand : null
      if (brand?.slug && m.slug) {
        out.push({
          brandSlug: brand.slug,
          slug: m.slug,
          updatedAt: m.updatedAt ?? new Date(0).toISOString(),
        })
      }
    }
    return out
  },
  ['sitemap-models'],
  { tags: [TAG.models] },
)

// -------------------------------------------------------------- reviews
export type ReviewsResult = { reviews: Review[]; average: number; count: number }

/** Pages never get the author's phone (STAGE_FORMS_24B) — the Local API ignores field access. */
const publicReview = (r: Review): Review => {
  const out = { ...r }
  delete out.phone
  return out
}

/** Published reviews (newest first) plus the average rating over all published. */
export const getReviews = cachedRead(
  async (limit: number = 8): Promise<ReviewsResult> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'reviews',
      where: { published: { equals: true } },
      sort: '-createdAt',
      limit,
      depth: 1, // populate photo for the review thumbnails
    })
    // Average over all published reviews, not just the shown page.
    const all =
      res.totalDocs <= res.docs.length
        ? res.docs
        : (
            await payload.find({
              collection: 'reviews',
              where: { published: { equals: true } },
              limit: 1000,
              depth: 0,
            })
          ).docs
    const count = all.length
    const average = count ? all.reduce((s, r) => s + (r.rating ?? 0), 0) / count : 0
    return { reviews: res.docs.map(publicReview), average, count }
  },
  ['reviews'],
  { tags: [TAG.reviews] },
  [8],
)

/** Published reviews for one product (newest first) plus the average over that
 * product's published reviews. Empty → the product-page block hides itself. */
export const getReviewsForProduct = cachedRead(
  async (productId: number, limit: number = 9): Promise<ReviewsResult> => {
    const payload = await getPayloadClient()
    const where: Where = {
      and: [{ published: { equals: true } }, { product: { equals: productId } }],
    }
    const res = await payload.find({
      collection: 'reviews',
      where,
      sort: '-createdAt',
      limit,
      depth: 1, // populate photo for the review thumbnails
    })
    const all =
      res.totalDocs <= res.docs.length
        ? res.docs
        : (await payload.find({ collection: 'reviews', where, limit: 1000, depth: 0 })).docs
    const count = all.length
    const average = count ? all.reduce((s, r) => s + (r.rating ?? 0), 0) / count : 0
    return { reviews: res.docs.map(publicReview), average, count }
  },
  ['reviews-for-product'],
  { tags: [TAG.reviews] },
  [undefined, 9],
)

// -------------------------------------------------------------- mega-menu
export type MegaMenuModel = { slug: string; name: string; line: string; href: string }
export type MegaMenuBrand = {
  slug: string
  name: string
  logo: string | null
  href: string
  total: number
  models: MegaMenuModel[]
}
export type MegaMenuCategory = { slug: string; name: string; count: number; href: string }
export type MegaMenuData = { brands: MegaMenuBrand[]; categories: MegaMenuCategory[] }

/**
 * Everything the catalog mega-menu (DLSMegaMenu3) needs: all brands with their
 * models (so the panel can switch brand client-side) and category rows. Hrefs
 * are real §8 URLs. (The export's "Популярне у …" filler for short brands was
 * dropped on owner request, 27.11.)
 */
export const getMegaMenu = cachedRead(
  async (locale: Locale = 'uk'): Promise<MegaMenuData> => {
    const prefix = locale === 'uk' ? '' : '/ru'
    // One models query for all brands + the shared in-stock counts (was one
    // getModelsByBrand per brand, each with a count per model — STAGE_COLD_CACHE_21).
    // Same set and order as getModelsByBrand: published, default (`_order`) sort.
    const payload = await getPayloadClient()
    const [brandsRaw, allModels, counts] = await Promise.all([
      getBrands(),
      payload.find({
        collection: 'models',
        locale,
        where: { published: { equals: true } },
        limit: 1000,
        depth: 0,
      }),
      getInStockCounts(),
    ])
    const modelsByBrand = new Map<number, Model[]>()
    for (const m of allModels.docs) {
      const bId = relId(m.brand as number | { id: number } | null)
      if (bId == null) continue
      const list = modelsByBrand.get(bId) ?? []
      list.push(m)
      modelsByBrand.set(bId, list)
    }

    const brands: MegaMenuBrand[] = await Promise.all(
      brandsRaw.map(async (b) => {
        const slug = b.slug ?? ''
        const modelsFull: ModelWithCount[] = slug
          ? (modelsByBrand.get(b.id) ?? []).map((m) => ({
              ...m,
              partsCount: counts.byModel[m.id] ?? 0,
            }))
          : []
        const models: MegaMenuModel[] = modelsFull
          .filter((m) => m.slug)
          .map((m) => {
            const years = modelYears(m)
            return {
              slug: m.slug as string,
              name: modelDisplayName(m),
              line: years ? `${years} — ${partsLabel(m.partsCount)}` : partsLabel(m.partsCount),
              href: `${prefix}/brand/${slug}/${m.slug as string}`,
            }
          })
        const total = modelsFull.reduce((s, m) => s + m.partsCount, 0)

        const logo =
          b.logoColor && typeof b.logoColor === 'object' ? (b.logoColor.url ?? null) : null
        return {
          slug,
          name: b.name,
          logo,
          href: `${prefix}/brand/${slug}`,
          total,
          models,
        }
      }),
    )

    // Only brands with catalog content (a brand with no models has nothing to
    // show and would open an empty column); busiest first, as the export orders.
    const withModels = brands.filter((b) => b.models.length > 0)
    withModels.sort((a, b) => b.total - a.total)

    const cats = await getCategoryTree(locale)
    const categories: MegaMenuCategory[] = cats
      .filter((c) => c.slug)
      .map((c) => ({
        slug: c.slug as string,
        name: c.name,
        count: c.partsCount,
        href: `${prefix}/catalog/${c.slug as string}`,
      }))
      // Export shows categories busiest-first.
      .sort((a, b) => b.count - a.count)

    return { brands: withModels, categories }
  },
  ['mega-menu'],
  { tags: [TAG.brands, TAG.models, TAG.categories, TAG.products] },
  ['uk'],
)

// Re-export tag helpers for callers that need targeted revalidation.
export { TAG, productTag, pageTag }

// Search data layer (DEV_CONTEXT §7, STAGE_4).
export * from './search'

// -------------------------------------------------------------- vacancies
/** Published vacancies in admin order (`_order`), STAGE_VACANCIES. */
export const getVacancies = cachedRead(
  async (locale: Locale = 'uk'): Promise<Vacancy[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'vacancies',
      locale,
      where: { published: { equals: true } },
      sort: '_order',
      limit: 100,
      depth: 0,
    })
    return res.docs
  },
  ['vacancies'],
  { tags: [TAG.vacancies] },
  ['uk'],
)

/** One published vacancy by slug, or null (→ 404). */
export const getVacancy = cachedRead(
  async (slug: string, locale: Locale = 'uk'): Promise<Vacancy | null> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'vacancies',
      locale,
      where: { and: [{ slug: { equals: slug } }, { published: { equals: true } }] },
      limit: 1,
      depth: 0,
    })
    return res.docs[0] ?? null
  },
  ['vacancy'],
  { tags: [TAG.vacancies] },
  [undefined, 'uk'],
)

/** «Вакансії» page texts and photos (global `vacanciesPage`). */
export const getVacanciesPage = cachedRead(
  async (locale: Locale = 'uk'): Promise<VacanciesPage> => {
    const payload = await getPayloadClient()
    return payload.findGlobal({ slug: 'vacanciesPage', locale, depth: 1 })
  },
  ['vacancies-page'],
  { tags: [TAG.vacanciesPage] },
  ['uk'],
)

/** Published vacancy slugs for the sitemap `/vacancies/<slug>` URLs. */
export const getSitemapVacancies = cachedRead(
  async (): Promise<{ slug: string; updatedAt: string }[]> => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'vacancies',
      where: { published: { equals: true } },
      limit: 1000,
      depth: 0,
      select: { slug: true, updatedAt: true } as never,
    })
    const docs = res.docs as { slug?: string | null; updatedAt?: string | null }[]
    return docs
      .filter((d): d is { slug: string; updatedAt?: string | null } => !!d.slug)
      .map((d) => ({ slug: d.slug, updatedAt: d.updatedAt ?? new Date(0).toISOString() }))
  },
  ['sitemap-vacancies'],
  { tags: [TAG.vacancies] },
)
