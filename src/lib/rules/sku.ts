/**
 * Article numbers (SKU) by car model (owner decision 02.12, docs/products/SKU_PREFIXES.md).
 *
 *   sku = <prefix>-<4 digits>   e.g. FR06-0001 — Ford Ranger 2006–2012, part #1.
 *
 * The prefix identifies the model (its letters) and generation (its digits); it
 * lives on the model record (`models.skuPrefix`, admin-editable, unique). Parts
 * with no real model get a shared prefix: tyres/disks → `TD` (they have no model
 * by nature, Р49), everything else without a model → `UNI`. «На перевірці» has no
 * prefix of its own — it is a temporary state, while the article is permanent;
 * such a part sits in TD/UNI until it gets a model, then the manager renumbers it
 * by hand (the old code 301-redirects via `previousSkus`).
 *
 * Replaces the temporary Prom/seed articles (`PROM-…`, `DLS-…`, raw Prom codes).
 */

/** Tyres & disks bind by size, not model → one shared prefix (Р49). */
export const SKU_PREFIX_TD = 'TD'
/** Any other part with no model (e.g. a gearbox not tied to a generation). */
export const SKU_PREFIX_UNI = 'UNI'
/** Category slug whose parts always use `TD` regardless of model. */
export const TIRES_WHEELS_CATEGORY = 'shyny-ta-dysky'

/** A valid prefix: 2–5 latin uppercase letters/digits (2 allows `TD`). */
export const SKU_PREFIX_RE = /^[A-Z0-9]{2,5}$/
/** A full article: prefix + «-» + exactly 4 digits. */
export const SKU_RE = /^[A-Z0-9]{2,5}-\d{4}$/

export function isValidSkuPrefix(prefix: string): boolean {
  return SKU_PREFIX_RE.test(prefix)
}

export function isValidSku(sku: string): boolean {
  return SKU_RE.test(sku)
}

/** `("FR06", 1) → "FR06-0001"`. */
export function formatSku(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(4, '0')}`
}

/** Parse a model-article; returns null for legacy/temporary codes (PROM-…, raw codes). */
export function parseSku(sku: string): { prefix: string; seq: number } | null {
  const m = /^([A-Z0-9]{2,5})-(\d{4})$/.exec(sku)
  if (!m) return null
  return { prefix: m[1], seq: Number(m[2]) }
}

/**
 * The prefix a product belongs to. Tyres/disks → `TD`; otherwise the model's
 * prefix; a part with no model prefix → `UNI`.
 */
export function skuPrefixFor(input: {
  categorySlug?: string | null
  modelPrefix?: string | null
}): string {
  if (input.categorySlug === TIRES_WHEELS_CATEGORY) return SKU_PREFIX_TD
  const p = (input.modelPrefix ?? '').trim()
  return p || SKU_PREFIX_UNI
}

/**
 * Request context key: change the article WITHOUT keeping the old one in
 * `previousSkus` — only for a never-published draft whose article is another
 * product's old article (`apply:tails-1712`, owner 17.12): that old address
 * belongs to the other product.
 */
export const SKIP_PREVIOUS_SKU = 'skipPreviousSku'

/**
 * Old SKUs to keep when a product's article changes, so the former
 * /product/<slug>-<oldSku> URL 301s to the new one (Stage 8a). The new SKU is
 * never listed as "previous" (a reused code is current again).
 */
export function mergePreviousSkus(
  prev: string[] | undefined,
  oldSku: string,
  newSku: string,
): string[] {
  const set = new Set<string>([...(prev ?? []), oldSku])
  set.delete(newSku)
  return [...set]
}

/**
 * Highest sequence already used for `prefix` among the given SKUs (0 if none).
 * Only well-formed `<prefix>-NNNN` articles count — legacy codes are ignored.
 */
export function maxSkuSeq(skus: Iterable<string>, prefix: string): number {
  let max = 0
  for (const sku of skus) {
    const parsed = parseSku(sku)
    if (parsed && parsed.prefix === prefix && parsed.seq > max) max = parsed.seq
  }
  return max
}

/**
 * Next free sequence of `prefix` (Р65): above every article of the prefix the
 * products have now, every article a product had before (`previousSkus`, owner
 * 17.12) AND every article ever given to a row of «Імпорт товарів» (owner
 * 14.12). A number once used never comes back: the result table hands articles
 * to the client, and an old article still 308s to its product — a draft under
 * it would take an old result table's updates and the old address. 17.12: three
 * cards moved B2500 → FR98, and the next import gave B2500-0001/0002 again.
 */
export function nextSkuSeq(
  prefix: string,
  existing: Iterable<string>,
  issued: Iterable<string> = [],
  previous: Iterable<string> = [],
): number {
  return (
    Math.max(maxSkuSeq(existing, prefix), maxSkuSeq(issued, prefix), maxSkuSeq(previous, prefix)) +
    1
  )
}
