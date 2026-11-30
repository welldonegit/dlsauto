import { describe, expect, it } from 'vitest'

import { orderSearchRows, type OrderRow } from '../search/order'

const rows: (OrderRow & { label: string })[] = [
  { id: 1, label: 'cheap-instock', price: 100, createdAt: '2026-01-01' },
  { id: 2, label: 'mid-instock', price: 500, createdAt: '2026-03-01' },
  { id: 3, label: 'sold-exact', price: 900, createdAt: '2026-02-01' },
  { id: 4, label: 'expensive', price: 9000, createdAt: '2026-05-01' },
]

describe('orderSearchRows', () => {
  it('floats an exact sold/reserved match first, whatever the sort (§A6)', () => {
    const rank = new Map<number, number>()
    for (const s of ['rel', 'cheap', 'exp', 'new', 'pop'] as const) {
      const out = orderSearchRows(rows, { rank, exactSoldIds: [3], sort: s })
      expect(out[0].id).toBe(3)
    }
  })

  it('orders by relevance rank desc for sort=rel', () => {
    const rank = new Map([
      [1, 0.1],
      [2, 9],
      [4, 2],
    ])
    const out = orderSearchRows(rows, { rank, exactSoldIds: [], sort: 'rel' })
    expect(out.map((r) => r.id)).toEqual([2, 4, 1, 3])
  })

  it('orders cheap → expensive for sort=cheap', () => {
    const out = orderSearchRows(rows, { rank: new Map(), exactSoldIds: [], sort: 'cheap' })
    expect(out.map((r) => r.id)).toEqual([1, 2, 3, 4])
  })

  it('is a pure copy (does not mutate input)', () => {
    const before = rows.map((r) => r.id)
    orderSearchRows(rows, { rank: new Map(), exactSoldIds: [2], sort: 'exp' })
    expect(rows.map((r) => r.id)).toEqual(before)
  })
})
