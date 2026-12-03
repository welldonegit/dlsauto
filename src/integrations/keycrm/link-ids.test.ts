import { describe, expect, it } from 'vitest'

import { planLinks } from './link-ids'

describe('planLinks', () => {
  it('links by sku, then by a previous sku (flagged)', () => {
    const plan = planLinks(
      [
        { id: 11, product_id: 101, sku: 'FR06-0001' },
        { id: 12, product_id: 102, sku: 'DLS-x0002' },
      ],
      [
        { id: 1, sku: 'FR06-0001' },
        { id: 2, sku: 'FR06-0002', previousSkus: ['DLS-x0002'] },
      ],
    )
    expect(plan.link).toEqual([
      { productId: 1, sku: 'FR06-0001', offerId: 11, keycrmProductId: 101 },
      { productId: 2, sku: 'FR06-0002', offerId: 12, keycrmProductId: 102, viaOldSku: 'DLS-x0002' },
    ])
    expect(plan.missing).toEqual([])
  })

  it('a re-run is a no-op; a different existing id is a conflict, not overwritten', () => {
    const plan = planLinks(
      [
        { id: 11, product_id: 101, sku: 'A' },
        { id: 12, product_id: 102, sku: 'B' },
      ],
      [
        { id: 1, sku: 'A', keycrmOfferId: 11 },
        { id: 2, sku: 'B', keycrmOfferId: 99 },
      ],
    )
    expect(plan.already).toBe(1)
    expect(plan.link).toEqual([])
    expect(plan.conflicts).toEqual(['B: linked to offer 99, KeyCRM says 12'])
  })

  it('reports duplicate offers, orphans and missing products', () => {
    const plan = planLinks(
      [
        { id: 11, product_id: 101, sku: 'A' },
        { id: 12, product_id: 102, sku: 'A' },
        { id: 13, product_id: 103, sku: 'ZZZ' },
        { id: 14, product_id: 104, sku: null },
      ],
      [
        { id: 1, sku: 'A' },
        { id: 2, sku: 'B' },
      ],
    )
    expect(plan.link.map((l) => l.offerId)).toEqual([11])
    expect(plan.conflicts).toEqual(['A: two KeyCRM offers (11, 12)'])
    expect(plan.orphanOffers).toEqual(['ZZZ', 'offer:14 (no sku)'])
    expect(plan.missing).toEqual(['B'])
  })
})
