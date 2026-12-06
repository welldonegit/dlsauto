/**
 * «Нове» (DEV_CONTEXT §5, Р9/Р38). Pure over an injected `now`, so testable.
 *
 * - A product is new when its arrival date (`receivedAt`) is less than 30 days
 *   ago, or it is pinned by hand (`pinnedNew`). Counted from `receivedAt`, never
 *   from `createdAt` — Prom-imported parts have no `receivedAt` and are not new.
 * - The pin only works for an available product (sold/reserved is never new).
 * - «Нові надходження» / «спочатку нові» share one order: pinned → with a
 *   `receivedAt` (newest arrival first) → the rest, newest `createdAt` first.
 */
export const NEW_WINDOW_DAYS = 30
const WINDOW_MS = NEW_WINDOW_DAYS * 24 * 60 * 60 * 1000

export type NewnessInput = {
  receivedAt?: string | Date | null
  pinnedNew?: boolean | null
}

const ms = (d: string | Date | null | undefined): number | null => {
  if (!d) return null
  const t = typeof d === 'string' ? Date.parse(d) : d.getTime()
  return Number.isNaN(t) ? null : t
}

/** True when the product shows as «Нове». `available` = can be bought now. */
export function isNew(p: NewnessInput, now: Date, available = true): boolean {
  if (!available) return false
  if (p.pinnedNew) return true
  const received = ms(p.receivedAt)
  if (received == null) return false
  return now.getTime() - received < WINDOW_MS
}

export type NewArrivalRow = NewnessInput & { createdAt?: string | Date | null }

/** Tier of the shared new-arrivals order: 0 pinned, 1 has a receivedAt, 2 the rest. */
export function newArrivalTier(p: NewArrivalRow): 0 | 1 | 2 {
  if (p.pinnedNew) return 0
  return ms(p.receivedAt) != null ? 1 : 2
}

/**
 * Comparator for the shared new-arrivals order (block on the home page, the
 * «спочатку нові» sort, search `new`): pinned → `receivedAt` desc → `createdAt`
 * desc. Inside a tier ties fall back to the newer `createdAt`.
 */
export function compareNewArrivals(a: NewArrivalRow, b: NewArrivalRow): number {
  const ta = newArrivalTier(a)
  const tb = newArrivalTier(b)
  if (ta !== tb) return ta - tb
  const ra = ms(a.receivedAt) ?? 0
  const rb = ms(b.receivedAt) ?? 0
  if (ra !== rb) return rb - ra
  return (ms(b.createdAt) ?? 0) - (ms(a.createdAt) ?? 0)
}

/**
 * `receivedAt` stamped on create (DEV_CONTEXT §5): a product made in the admin
 * or by the client-table import gets «today»; an explicit value is kept. The
 * Prom import passes `SKIP_RECEIVED_AT` in the request context — migrated
 * parts are not new arrivals (Р61). Returns the value to store, or undefined to
 * leave the field as is.
 */
export const SKIP_RECEIVED_AT = 'skipReceivedAt'

export function receivedAtOnCreate(args: {
  operation: string
  receivedAt: unknown
  context?: Record<string, unknown> | null
  now: Date
}): string | undefined {
  if (args.operation !== 'create') return undefined
  if (args.receivedAt) return undefined
  if (args.context?.[SKIP_RECEIVED_AT]) return undefined
  return args.now.toISOString()
}
