import { compareNewArrivals } from '@/lib/rules/isNew'

/** Search sort axes: relevance (default on /search) + the catalog's three. */
// No «popularity» axis until sales data exists (removed 06.12, back at stage 7).
export type SearchSort = 'rel' | 'new' | 'cheap' | 'exp'

/**
 * Order matched search rows (pure — no DB/Payload import, so it is unit-testable).
 * Exact sold/reserved number matches float first (§A6, «проданий з точним збігом —
 * першим»), then the chosen sort: relevance (rank desc) / new / cheap /
 * expensive — the same axes as the catalog.
 */
export type OrderRow = {
  id: number
  price?: number | null
  receivedAt?: string | null
  pinnedNew?: boolean | null
  createdAt?: string | null
}

export function orderSearchRows<T extends OrderRow>(
  rows: T[],
  opts: { rank: Map<number, number>; exactSoldIds: number[]; sort?: SearchSort },
): T[] {
  const exactFirst = new Set(opts.exactSoldIds)
  const rel = (d: T) => opts.rank.get(d.id) ?? 0
  const cmp: Record<string, (a: T, b: T) => number> = {
    rel: (a, b) => rel(b) - rel(a) || ts(b.createdAt) - ts(a.createdAt),
    // The shared new-arrivals order (catalog «спочатку нові», home block).
    new: compareNewArrivals,
    cheap: (a, b) => (a.price ?? 0) - (b.price ?? 0),
    exp: (a, b) => (b.price ?? 0) - (a.price ?? 0),
  }
  const by = cmp[opts.sort ?? 'rel'] ?? cmp.rel
  return rows
    .slice()
    .sort((a, b) => Number(exactFirst.has(b.id)) - Number(exactFirst.has(a.id)) || by(a, b))
}

function ts(v: string | null | undefined): number {
  return v ? new Date(v).getTime() : 0
}
