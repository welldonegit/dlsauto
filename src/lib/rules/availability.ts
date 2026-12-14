/**
 * Availability status (DEV_CONTEXT §5, Р39). Derived from `status` (manual
 * override: hidden / sold) plus the KeyCRM-driven numbers `quantity` (available
 * = in_stock − in_reserve) and `inReserve`:
 *   available > 0            → in_stock
 *   available 0, reserve > 0 → reserved  («Заброньовано», покупка закрыта)
 *   available 0, reserve 0   → sold       («Продано», страница живёт, альтернативы)
 */
export type Availability = 'in_stock' | 'reserved' | 'sold' | 'hidden'

/**
 * Life cycle of a product (batch 26, ARCH §2.2). Only `legacy` (every product
 * made before batch 26, the Prom import, the seed) and `open` (a new product the
 * site opened once KeyCRM had it with stock) are public; a `draft` and a
 * published new product `awaiting_keycrm` are seen nowhere on the site.
 */
export type Lifecycle = 'legacy' | 'draft' | 'awaiting_keycrm' | 'open'

export const PUBLIC_LIFECYCLES = ['legacy', 'open'] as const

/** Public by life cycle. Missing (a reader that did not select it) — `legacy`. */
export function isPublicLifecycle(lifecycle: Lifecycle | string | null | undefined): boolean {
  return lifecycle == null || (PUBLIC_LIFECYCLES as readonly string[]).includes(lifecycle)
}

export type AvailabilityInput = {
  status?: 'in_stock' | 'sold' | 'hidden' | null
  quantity?: number | null
  inReserve?: number | null
  lifecycle?: Lifecycle | null
}

export function availability(p: AvailabilityInput): Availability {
  if (p.status === 'hidden') return 'hidden'
  if (!isPublicLifecycle(p.lifecycle)) return 'hidden'
  if (p.status === 'sold') return 'sold'
  const qty = p.quantity ?? 0
  if (qty > 0) return 'in_stock'
  return (p.inReserve ?? 0) > 0 ? 'reserved' : 'sold'
}

/** Buyable right now — only in-stock counts; reserved/sold/hidden do not. */
export function isAvailable(p: AvailabilityInput): boolean {
  return availability(p) === 'in_stock'
}

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  in_stock: 'В наявності',
  reserved: 'Заброньовано',
  sold: 'Продано',
  hidden: 'Прихований',
}

/**
 * Query-level twin of {@link availability} for Payload `find`/`count`
 * (DEV_CONTEXT §5, Р39). A part is listable/buyable only when `status` is
 * `in_stock` AND the available `quantity` (= in_stock − in_reserve, KeyCRM) is
 * > 0. Reserved (quantity 0, inReserve > 0) and quantity-sold (quantity 0) keep
 * `status` `in_stock` in the DB, so a status-only filter leaks them into
 * listings, counters and recommendations — which Р39 forbids. This is the
 * single source for "shown in listings"; spread it into every such
 * where-clause. Surfaces that intentionally show sold/reserved WITH a status
 * (product page, Обране, «Ви дивилися») use {@link VISIBLE_WHERE}
 * instead and recompute {@link availability} per card. Batch 26: both carry
 * the life-cycle clause — a new product is public only once opened.
 */
export const IN_STOCK_WHERE = [
  { status: { equals: 'in_stock' } },
  { quantity: { greater_than: 0 } },
  { lifecycle: { in: [...PUBLIC_LIFECYCLES] } },
] as const

/**
 * «Seen on the site at all» (batch 26, ARCH §2.3): not hidden by `status` and
 * public by life cycle. Surfaces that show sold / reserved parts with their
 * status (product page by link, old-article redirect, cart, «Ви дивилися», the
 * sitemap, the Prom feed, links of a lead or a review) spread this instead of
 * `status != hidden`. Same for every `legacy` product as before.
 */
export const VISIBLE_WHERE = [
  { status: { not_equals: 'hidden' } },
  { lifecycle: { in: [...PUBLIC_LIFECYCLES] } },
] as const

/** {@link IN_STOCK_WHERE} / {@link VISIBLE_WHERE} life-cycle clause as SQL (raw queries). */
export const PUBLIC_LIFECYCLE_SQL = `lifecycle IN ('legacy', 'open')`
