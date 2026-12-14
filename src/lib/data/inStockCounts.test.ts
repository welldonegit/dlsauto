import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import { IN_STOCK_WHERE } from '@/lib/rules/availability'

import { tallyGroupedCounts } from './index'

describe('tallyGroupedCounts (STAGE_COLD_CACHE_21)', () => {
  it('sums (model, category) groups per model and per category', () => {
    expect(
      tallyGroupedCounts([
        { model: 1, category: 10, n: 2 },
        { model: 1, category: 11, n: 1 },
        { model: 2, category: 10, n: 4 },
        { model: null, category: 12, n: 3 },
        { model: 3, category: null, n: 5 },
      ]),
    ).toEqual({ byModel: { 1: 3, 2: 4, 3: 5 }, byCategory: { 10: 6, 11: 1, 12: 3 } })
  })

  it('is empty for no groups', () => {
    expect(tallyGroupedCounts([])).toEqual({ byModel: {}, byCategory: {} })
  })

  // getInStockCounts writes IN_STOCK_WHERE as SQL (`status = 'in_stock' AND
  // quantity > 0 AND lifecycle IN ('legacy', 'open')`, batch 26). Changed the
  // rule? Change that SQL too.
  it('IN_STOCK_WHERE is still what getInStockCounts encodes in SQL', () => {
    expect(IN_STOCK_WHERE).toEqual([
      { status: { equals: 'in_stock' } },
      { quantity: { greater_than: 0 } },
      { lifecycle: { in: ['legacy', 'open'] } },
    ])
  })
})
