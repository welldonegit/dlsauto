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

  it('a re-run is a no-op; one card under the sku with another id → relink (owner 14.12)', () => {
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
    expect(plan.relink).toEqual([
      { productId: 2, sku: 'B', fromOfferId: 99, offerId: 12, keycrmProductId: 102 },
    ])
    expect(plan.conflicts).toEqual([])
  })

  it('relink only for one exact, non-archived, free card; the rest stay conflicts', () => {
    const plan = planLinks(
      [
        { id: 21, product_id: 201, sku: 'TWO' },
        { id: 22, product_id: 202, sku: 'TWO' },
        { id: 23, product_id: 203, sku: 'ARCH', archived: true },
        { id: 24, product_id: 204, sku: 'old-sku' },
        { id: 25, product_id: 205, sku: 'case' },
        { id: 26, product_id: 206, sku: 'TAKEN' },
      ],
      [
        { id: 1, sku: 'TWO', keycrmOfferId: 91 },
        { id: 2, sku: 'ARCH', keycrmOfferId: 92 },
        { id: 3, sku: 'NEW-SKU', previousSkus: ['old-sku'], keycrmOfferId: 93 },
        { id: 4, sku: 'CASE', keycrmOfferId: 94 },
        { id: 5, sku: 'TAKEN', keycrmOfferId: 95 },
        { id: 6, sku: 'OTHER', keycrmOfferId: 26 },
      ],
    )
    expect(plan.relink).toEqual([])
    expect(plan.link).toEqual([])
    expect(plan.conflicts).toEqual([
      'TWO: linked to offer 91, KeyCRM says 21 (two KeyCRM offers)',
      'TWO: two KeyCRM offers (21, 22)',
      'ARCH: linked to offer 92, KeyCRM says 23 (archived in KeyCRM)',
      'NEW-SKU: linked to offer 93, KeyCRM says 24 (by an old sku)',
      'TAKEN: linked to offer 95, KeyCRM says 26 (offer linked to OTHER)',
      'CASE: linked to offer 94, KeyCRM has the sku only in another case (25)',
    ])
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
