import { revalidateTag } from 'next/cache'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  GlobalAfterChangeHook,
} from 'payload'

/**
 * Cache tags and Payload hooks that invalidate them (DEV_CONTEXT §5). The data
 * layer wraps reads in `unstable_cache` keyed by these tags; a write in the
 * admin fires the matching hook → `revalidateTag`. Hooks run both inside Next
 * (admin) and outside it (seed/CLI), so the call is guarded.
 */
export const TAG = {
  settings: 'settings',
  seo: 'seo',
  pickupPoints: 'pickup-points',
  brands: 'brands',
  models: 'models',
  categories: 'categories',
  partTypes: 'part-types',
  donors: 'donors',
  products: 'products',
  searchSynonyms: 'search-synonyms',
  pages: 'pages',
  banners: 'banners',
  reviews: 'reviews',
  vacancies: 'vacancies',
  vacanciesPage: 'vacancies-page',
} as const

export const productTag = (slug: string) => `product:${slug}`
export const pageTag = (slug: string) => `page:${slug}`

function safeRevalidate(tag: string): void {
  try {
    // Immediate on-demand invalidation. `{ expire: 0 }` makes Next mark the tag
    // as a full revalidation (`pathWasRevalidated`), so the NEXT read of an
    // `unstable_cache` entry with this tag recomputes synchronously and the edit
    // is live on the very first request (no restart). The `'max'` profile instead
    // behaves as stale-while-revalidate here — the first request after an edit
    // serves STALE, which reads as "needs a restart" and would let a sold part
    // look in-stock for one request (strict availability, Р28/§6, ADR 0009).
    // `revalidateTag` requires the 2nd arg; only `expire` is a valid field.
    revalidateTag(tag, { expire: 0 })
  } catch {
    // Called outside a request/render scope (seed, migration, worker) — ignore.
  }
}

type Doc = Record<string, unknown> & { slug?: string }

/** afterChange / afterDelete hook invalidating a fixed tag plus per-doc tags. */
export function afterWriteRevalidate(
  base: string,
  perDoc?: (doc: Doc) => string[],
): { afterChange: CollectionAfterChangeHook; afterDelete: CollectionAfterDeleteHook } {
  const run = (doc: Doc) => {
    safeRevalidate(base)
    perDoc?.(doc).forEach(safeRevalidate)
  }
  return {
    afterChange: ({ doc }) => {
      run(doc as Doc)
      return doc
    },
    afterDelete: ({ doc }) => {
      run(doc as Doc)
      return doc
    },
  }
}

/**
 * Tags whose cached data embeds media (photos, logos, banners, team / vacancy
 * images) — what an edited media record can appear in.
 */
export const MEDIA_EMBEDDING_TAGS: readonly string[] = [
  TAG.products,
  TAG.pages,
  TAG.categories,
  TAG.brands,
  TAG.reviews,
  TAG.vacancies,
  TAG.vacanciesPage,
]

/**
 * Media afterChange (STAGE_SPEED_20, owner 09.12): an edit of an EXISTING media
 * record (crop / focal point / replaced file / alt, from the admin or REST)
 * drops the caches that embed media, so pages pick up the new `?v=` address
 * (src/lib/media-url.ts) on the first request. A new upload is not referenced
 * yet — nothing to drop. Bulk writers (Prom import, seed) run outside Next where
 * `revalidateTag` is a no-op, and reset the web cache once per run themselves
 * (`revalidateWebAfterScript`).
 */
export const mediaRevalidate: CollectionAfterChangeHook = ({ doc, operation }) => {
  if (operation === 'update') MEDIA_EMBEDDING_TAGS.forEach(safeRevalidate)
  return doc
}

/**
 * Global (settings) afterChange hook. `ignoreFieldsOnly` — top-level field names
 * whose change alone must NOT invalidate the cache (the monoPay signing key is
 * written server-side and owner-mandated not to reset the page cache, STAGE_MONOPAY):
 * if every differing top-level field is in this list, revalidation is skipped.
 */
export function globalRevalidate(
  tag: string,
  ignoreFieldsOnly: readonly string[] = [],
): GlobalAfterChangeHook {
  // `updatedAt` bumps on every write — never counts as a meaningful change.
  const ignored = new Set([...ignoreFieldsOnly, 'updatedAt'])
  return ({ doc, previousDoc }) => {
    if (ignoreFieldsOnly.length && previousDoc) {
      const cur = doc as Record<string, unknown>
      const prev = previousDoc as Record<string, unknown>
      const keys = new Set([...Object.keys(cur), ...Object.keys(prev)])
      let changedMeaningful = false
      for (const key of keys) {
        if (JSON.stringify(cur[key]) === JSON.stringify(prev[key])) continue
        if (!ignored.has(key)) {
          changedMeaningful = true
          break
        }
      }
      if (!changedMeaningful) return doc
    }
    safeRevalidate(tag)
    return doc
  }
}
