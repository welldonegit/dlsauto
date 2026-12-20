import { sql } from '@payloadcms/db-postgres'

import type { Locale } from '@/i18n/config'
import { getPayloadClient } from '@/lib/payload'
import { availability, IN_STOCK_WHERE, VISIBLE_WHERE } from '@/lib/rules'
import { orderSearchRows, type SearchSort } from '@/lib/search/order'
import { isPureNumberQuery, parseQuery, type SearchRef } from '@/lib/search/parse'
import { partTypeSearchNames } from '@/lib/search/part-type-names'
import type { Product } from '@/payload-types'

import {
  type CatalogFacet,
  type CatalogParams,
  type CatalogResult,
  type AttrFacetCounts,
  countAttrFacets,
  facetClauses,
  facetPassChecks,
  facetValues,
  hasVideoPhoto,
  toConditionFacets,
} from './index'
import { cachedRead } from './cache'
import { TAG } from './revalidate'

/**
 * Search data layer (DEV_CONTEXT §7, ADR 002, STAGE_4 §A). Postgres full-text
 * (`dls_search` config = simple + unaccent) + pg_trgm, on the indexes from the
 * `20261130_124500_search_indexes` migration. Free text is matched here; parsed
 * brand/model/category become ordinary facet filters (reusing {@link facetClauses}).
 * Everything is wrapped in `unstable_cache` with the products/categories tags, so
 * an admin edit (name, OEM) is live on the next request (ADR 006/0009).
 */

type Drizzle = { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> }
function drizzle(payload: Awaited<ReturnType<typeof getPayloadClient>>): Drizzle {
  return (payload.db as unknown as { drizzle: Drizzle }).drizzle
}

const CANDIDATE_CAP = 500
/** word_similarity floor for the typo fallback (measured on the seed, §A/приёмка). */
const TYPO_THRESHOLD = 0.3

/** The reference lists the parser needs (brands, models, part-type aliases, categories, synonyms). */
export const getSearchRef = cachedRead(
  async (locale: Locale = 'uk'): Promise<SearchRef> => {
    const payload = await getPayloadClient()
    const [brands, models, partTypes, ukTypes, categories, synonyms] = await Promise.all([
      payload.find({
        collection: 'brands',
        where: { published: { equals: true } },
        limit: 200,
        depth: 0,
      }),
      payload.find({
        collection: 'models',
        locale,
        where: { published: { equals: true } },
        limit: 500,
        depth: 1,
      }),
      payload.find({ collection: 'part-types', locale, limit: 500, depth: 1 }),
      // On /ru the type is also found by its uk name (STAGE_RU_3, owner 20.12).
      locale === 'uk'
        ? null
        : payload.find({
            collection: 'part-types',
            locale: 'uk',
            limit: 500,
            depth: 0,
            select: { name: true },
          }),
      payload.find({
        collection: 'categories',
        locale,
        where: { published: { equals: true } },
        limit: 100,
        depth: 0,
      }),
      payload.find({
        collection: 'search-synonyms',
        where: { published: { equals: true } },
        limit: 500,
        depth: 0,
      }),
    ])
    const brandById = new Map(
      brands.docs.map((b) => [b.id, { slug: b.slug as string, name: b.name }]),
    )
    const catById = new Map(categories.docs.map((c) => [c.id, c.slug as string]))
    const ukName = new Map((ukTypes?.docs ?? []).map((t) => [t.id, t.name]))
    return {
      synonyms: synonyms.docs.map((s) => ({
        term: s.term as string,
        replacement: s.replacement as string,
      })),
      brands: brands.docs.map((b) => ({ slug: b.slug as string, name: b.name })),
      models: models.docs
        .map((m) => {
          const brand = m.brand && typeof m.brand === 'object' ? brandById.get(m.brand.id) : null
          if (!brand || !m.slug) return null
          const aliases = [m.twinName, m.generation].filter((x): x is string => !!x)
          return {
            slug: m.slug as string,
            name: m.name,
            brandSlug: brand.slug,
            brandName: brand.name,
            aliases,
          }
        })
        .filter((m): m is NonNullable<typeof m> => m !== null),
      partTypes: partTypes.docs
        .map((pt) => {
          const catId = typeof pt.category === 'object' ? pt.category?.id : pt.category
          const categorySlug = catId != null ? catById.get(catId) : undefined
          if (!categorySlug) return null
          const names = partTypeSearchNames(
            pt.name,
            ukName.get(pt.id) ?? pt.name,
            (pt.aliases ?? []).map((a) => a.value),
          )
          return { names, categorySlug }
        })
        .filter((p): p is NonNullable<typeof p> => p !== null),
      categories: categories.docs.map((c) => ({ slug: c.slug as string, name: c.name })),
    }
  },
  ['search-ref'],
  { tags: [TAG.brands, TAG.models, TAG.partTypes, TAG.categories, TAG.searchSynonyms] },
  ['uk'],
)

/** Build a `to_tsquery` string: each word → prefix lexeme, AND-joined (export semantics). */
function tsqueryFor(words: string[]): string {
  return words
    .map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .map((w) => `${w}:*`)
    .join(' & ')
}

export type ExactMatch = {
  id: number
  slug: string | null
  sku: string
  availability: ReturnType<typeof availability>
}

/** Products whose normalized OEM / cross-number / SKU equals `numberNorm` exactly (not hidden). */
export const getExactNumberMatches = cachedRead(
  async (numberNorm: string, locale: Locale = 'uk'): Promise<ExactMatch[]> => {
    if (!numberNorm) return []
    const payload = await getPayloadClient()
    const { rows } = await drizzle(payload).execute(sql`
      SELECT p.id FROM products p WHERE dls_normalize_number(p.sku) = ${numberNorm}
      UNION
      SELECT t.parent_id AS id FROM products_texts t
        WHERE t.path IN ('oemNormalized', 'crossNormalized') AND t.text = ${numberNorm}`)
    const ids = rows.map((r) => Number(r.id))
    if (!ids.length) return []
    const res = await payload.find({
      collection: 'products',
      locale,
      where: { and: [{ id: { in: ids } }, ...VISIBLE_WHERE] },
      limit: ids.length,
      depth: 0,
      select: { slug: true, sku: true, status: true, quantity: true, inReserve: true } as never,
    })
    const docs = res.docs as {
      id: number
      slug?: string | null
      sku: string
      status?: 'in_stock' | 'sold' | 'hidden' | null
      quantity?: number | null
      inReserve?: number | null
    }[]
    return docs.map((p) => ({
      id: p.id,
      slug: p.slug ?? null,
      sku: p.sku,
      availability: availability({
        status: p.status,
        quantity: p.quantity,
        inReserve: p.inReserve,
      }),
    }))
  },
  ['search-exact'],
  { tags: [TAG.products] },
  [undefined, 'uk'],
)

export type SearchParams = Omit<CatalogParams, 'sort'> & {
  words?: string[]
  numberNorm?: string
  sort?: SearchSort
}
export type SearchResult = CatalogResult & {
  /** sold/reserved exact-number matches, shown first with status (§A6). */
  exactSoldIds: number[]
}

/** Candidate product ids with a relevance rank (FTS + prefix + typo + number). */
async function searchCandidates(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  locale: Locale,
  words: string[],
  numberNorm: string | undefined,
  /** Trigram typo fallback on the name; off for a pure-number query (autocomplete). */
  typoFallback = true,
): Promise<Map<number, number>> {
  const db = drizzle(payload)
  const rank = new Map<number, number>()
  const add = (id: number, delta: number) => rank.set(id, Math.max(rank.get(id) ?? 0, 0) + delta)

  const tsq = tsqueryFor(words)
  const doc = sql`coalesce(pl."name", '') || ' ' || coalesce(pl."search_keywords", '') || ' ' || coalesce(pl."description"::text, '')`
  if (tsq) {
    const first = (words[0] ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    const { rows } = await db.execute(sql`
      SELECT pl._parent_id AS id,
        ts_rank(to_tsvector('dls_search', ${doc}), to_tsquery('dls_search', ${tsq})) AS rank,
        (lower(coalesce(pl."name", '')) LIKE ${first + '%'}) AS pfx
      FROM products_locales pl
      WHERE pl._locale = ${locale}
        AND to_tsvector('dls_search', ${doc}) @@ to_tsquery('dls_search', ${tsq})
      LIMIT ${CANDIDATE_CAP}`)
    for (const r of rows) add(Number(r.id), Number(r.rank) + (r.pfx ? 0.5 : 0))
  }

  // Typo fallback via trigram word_similarity on the name (bounded scan, ~1.5k rows).
  // Skipped when the query is just a part number: «TD-0006» fuzzily hits names
  // with «TDI» + a 0-led OEM (TRG02-0030 scored 0.33 > threshold).
  if (tsq && typoFallback) {
    const joined = words.join(' ').toLowerCase()
    const { rows: tr } = await db.execute(sql`
      SELECT pl._parent_id AS id, word_similarity(${joined}, lower(coalesce(pl."name", ''))) AS sim
      FROM products_locales pl
      WHERE pl._locale = ${locale}
        AND word_similarity(${joined}, lower(coalesce(pl."name", ''))) > ${TYPO_THRESHOLD}
      ORDER BY sim DESC
      LIMIT ${CANDIDATE_CAP}`)
    for (const r of tr) add(Number(r.id), Number(r.sim) * 0.8)
  }

  if (numberNorm) {
    const { rows } = await db.execute(sql`
      SELECT t.parent_id AS id FROM products_texts t
        WHERE t.path IN ('oemNormalized', 'crossNormalized') AND t.text LIKE ${numberNorm + '%'}
      UNION
      SELECT p.id FROM products p WHERE dls_normalize_number(p.sku) LIKE ${numberNorm + '%'}
      LIMIT ${CANDIDATE_CAP}`)
    for (const r of rows) add(Number(r.id), 5)
  }
  return rank
}

export const getSearchResults = cachedRead(
  async (p: SearchParams): Promise<SearchResult> => {
    const payload = await getPayloadClient()
    const locale = p.locale ?? 'uk'
    const limit = p.limit ?? 20
    const hasText = !!(p.words?.length || p.numberNorm)

    // 1. Candidate ids (relevance) + exact matches (sold-first + id restriction).
    const rankMap = hasText
      ? await searchCandidates(payload, locale, p.words ?? [], p.numberNorm)
      : new Map<number, number>()
    const exact = p.numberNorm ? await getExactNumberMatches(p.numberNorm, locale) : []
    const exactSoldIds = exact.filter((e) => e.availability !== 'in_stock').map((e) => e.id)
    const candidateIds = hasText
      ? Array.from(new Set([...rankMap.keys(), ...exact.map((e) => e.id)]))
      : null

    // 2. Availability: in-stock, OR an exact sold/reserved match (§A6).
    const availabilityClause = exactSoldIds.length
      ? { or: [{ and: [...IN_STOCK_WHERE] }, { id: { in: exactSoldIds } }] }
      : { and: [...IN_STOCK_WHERE] }

    // 3. Base pass (facets, minus the category, video, «Стан» and «Сторона»
    // filters) — small select for facets, video detection, ordering and
    // total. Each facet counts over every OTHER filter; the left-off filters are
    // applied in memory below.
    const baseAnd: Record<string, unknown>[] = [
      availabilityClause,
      ...facetClauses({ ...p, conditions: undefined, sides: undefined }),
    ]
    if (candidateIds) {
      if (!candidateIds.length) {
        return {
          products: [],
          total: 0,
          categoryFacets: await emptyFacets(payload, locale),
          conditionFacets: [],
          sideValues: [],
          hasVideo: false,
          exactSoldIds: [],
        }
      }
      baseAnd.push({ id: { in: candidateIds } })
    }
    const base = await payload.find({
      collection: 'products',
      where: { and: baseAnd } as never,
      depth: 1,
      limit: 5000,
      select: {
        category: true,
        photos: true,
        price: true,
        receivedAt: true,
        pinnedNew: true,
        createdAt: true,
        conditionLabel: true,
        position: true,
      } as never,
    })

    type Row = {
      id: number
      category?: number | { id: number } | null
      photos?: (number | { mimeType?: string | null } | null)[] | null
      price?: number | null
      receivedAt?: string | null
      pinnedNew?: boolean | null
      createdAt?: string | null
      conditionLabel?: string | null
      position?: string | null
    }
    const allRows = base.docs as Row[]
    // «Стан» and «Сторона» narrow everything but their own facet.
    const checks = new Map(allRows.map((d) => [d.id, facetPassChecks(d, p)]))
    const passesAttrs = (d: Row) => {
      const ok = checks.get(d.id)!
      return ok.cond && ok.side
    }
    const rows = allRows.filter(passesAttrs)
    const facetMap = new Map<number, number>()
    const videoIds = new Set<number>()
    for (const d of allRows) {
      if (hasVideoPhoto(d.photos)) videoIds.add(d.id)
    }
    // Category counts also follow «З відео перевірки» (owner 07.12).
    for (const d of rows) {
      if (p.video && !videoIds.has(d.id)) continue
      const c = typeof d.category === 'object' ? d.category?.id : d.category
      if (c != null) facetMap.set(c, (facetMap.get(c) ?? 0) + 1)
    }
    const hasVideo = rows.some((d) => videoIds.has(d.id))

    const cats = await payload.find({
      collection: 'categories',
      locale,
      where: { published: { equals: true } },
      depth: 0,
      limit: 100,
      sort: '_order',
    })
    const slugById = new Map(cats.docs.map((c) => [c.id, c.slug as string]))
    const categoryFacets: CatalogFacet[] = cats.docs.map((c) => ({
      slug: c.slug as string,
      name: c.name,
      count: facetMap.get(c.id) ?? 0,
    }))

    // 4. Apply the category + video filters that the base pass left off, then order.
    // The «Стан»/«Сторона» facets count over the same selection, each
    // without its own filter.
    const catSlugs = p.categories?.length ? new Set(p.categories) : null
    const passesCatVideo = (d: Row) => {
      if (catSlugs) {
        const cid = typeof d.category === 'object' ? d.category?.id : d.category
        if (cid == null || !catSlugs.has(slugById.get(cid) ?? '')) return false
      }
      if (p.video && !videoIds.has(d.id)) return false
      return true
    }
    const counts: AttrFacetCounts = {
      conditionCounts: new Map(),
      sideCounts: new Map(),
    }
    for (const d of allRows) {
      if (passesCatVideo(d)) countAttrFacets(d, checks.get(d.id)!, counts)
    }
    const conditionFacets = toConditionFacets(counts.conditionCounts)
    const sideValues = facetValues(counts.sideCounts)
    const list = rows.filter(passesCatVideo)

    const ordered = orderSearchRows(list, { rank: rankMap, exactSoldIds, sort: p.sort })

    const total = ordered.length
    const pageIds = ordered.slice(0, limit).map((d) => d.id)

    // 5. Fetch the visible slice in full (localized, depth 1) and restore order.
    let products: Product[] = []
    if (pageIds.length) {
      const res = await payload.find({
        collection: 'products',
        locale,
        where: { id: { in: pageIds } },
        depth: 1,
        limit: pageIds.length,
      })
      const byId = new Map(res.docs.map((d) => [d.id, d]))
      products = pageIds.map((id) => byId.get(id)).filter((d): d is Product => !!d)
    }

    return {
      products,
      total,
      categoryFacets,
      conditionFacets,
      sideValues,
      hasVideo,
      exactSoldIds,
    }
  },
  ['search-results'],
  { tags: [TAG.products, TAG.categories] },
)

// -------------------------------------------------------------- autocomplete
export type Suggestion = {
  type: 'product' | 'model' | 'category'
  label: string
  sub?: string
  href: string
  photo?: string | null
  price?: number
  /** Product article — GA4 `item_id` when a product suggestion is chosen. */
  sku?: string
}

const SUGGEST_MAX = 8

/** Autocomplete suggestions (DEV_CONTEXT §7): products, models, categories; ≤ 8. */
export const getSuggestions = cachedRead(
  async (rawQuery: string, locale: Locale = 'uk'): Promise<Suggestion[]> => {
    const q = rawQuery.trim()
    if (q.length < 3) return []
    const payload = await getPayloadClient()
    const prefix = locale === 'uk' ? '' : '/ru'
    const ref = await getSearchRef(locale)
    const lower = q.toLowerCase()

    // Models + categories: substring match on the cached reference (fast, in-memory).
    const models: Suggestion[] = ref.models
      .filter(
        (m) =>
          m.name.toLowerCase().includes(lower) ||
          m.brandName.toLowerCase().includes(lower) ||
          `${m.brandName} ${m.name}`.toLowerCase().includes(lower) ||
          m.aliases.some((a) => a.toLowerCase().includes(lower)),
      )
      .slice(0, 3)
      .map((m) => ({
        type: 'model' as const,
        label: `${m.brandName} ${m.name}`,
        href: `${prefix}/brand/${m.brandSlug}/${m.slug}`,
      }))
    const categories: Suggestion[] = ref.categories
      .filter((c) => c.name.toLowerCase().includes(lower))
      .slice(0, 2)
      .map((c) => ({
        type: 'category' as const,
        label: c.name,
        href: `${prefix}/catalog/${c.slug}`,
      }))

    // Products: reuse the ranked candidate search on the raw tokens + number.
    const words = q.split(/[\s,;]+/).filter((w) => w.length > 1)
    const numberNorm = /\d/.test(q) ? q.toLowerCase().replace(/[\s.\-]+/g, '') : undefined
    // A pure-number query (same test as the exact-number redirect) gets no
    // fuzzy name matches — only the number itself.
    const typoFallback = !isPureNumberQuery(parseQuery(q, ref))
    const rank = await searchCandidates(payload, locale, words, numberNorm, typoFallback)
    const topIds = [...rank.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => id)
    let products: Suggestion[] = []
    if (topIds.length) {
      const res = await payload.find({
        collection: 'products',
        locale,
        where: { and: [{ id: { in: topIds } }, ...IN_STOCK_WHERE] },
        depth: 1,
        limit: topIds.length,
        select: {
          name: true,
          sku: true,
          slug: true,
          price: true,
          oem: true,
          photos: true,
        } as never,
      })
      type Doc = {
        id: number
        name: string
        sku: string
        slug?: string | null
        price?: number | null
        oem?: { number?: string }[] | null
        photos?: ({ url?: string | null } | number | null)[] | null
      }
      const docs = res.docs as unknown as Doc[]
      const byId = new Map(docs.map((d) => [d.id, d]))
      products = topIds
        .map((id) => byId.get(id))
        .filter((d): d is Doc => !!d)
        .map((d) => {
          const firstPhoto = (d.photos ?? []).find(
            (ph): ph is { url?: string | null } => !!ph && typeof ph === 'object' && 'url' in ph,
          )
          return {
            type: 'product' as const,
            label: d.name,
            sub: (d.oem?.[0]?.number ?? '') || undefined,
            href: `${prefix}/product/${d.slug ?? d.id}-${d.sku}`,
            price: d.price ?? undefined,
            photo: firstPhoto?.url ?? null,
            sku: d.sku,
          }
        })
    }

    return [...products, ...models, ...categories].slice(0, SUGGEST_MAX)
  },
  ['search-suggest'],
  { tags: [TAG.products, TAG.models, TAG.categories, TAG.searchSynonyms] },
  [undefined, 'uk'],
)

async function emptyFacets(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  locale: Locale,
): Promise<CatalogFacet[]> {
  const cats = await payload.find({
    collection: 'categories',
    locale,
    where: { published: { equals: true } },
    depth: 0,
    limit: 100,
    sort: '_order',
  })
  return cats.docs.map((c) => ({ slug: c.slug as string, name: c.name, count: 0 }))
}
