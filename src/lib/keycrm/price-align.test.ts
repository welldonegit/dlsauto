import { describe, expect, it } from 'vitest'

import { pickDiffs, planPriceAlign } from './price-align'

describe('price:align plan (Р92)', () => {
  const products = [
    { id: 1, sku: 'A-1', price: 1000, offerId: 11 },
    { id: 2, sku: 'A-2', price: 2000, offerId: 12 },
    { id: 3, sku: 'A-3', price: 3000, offerId: 13 },
    { id: 4, sku: 'A-4', price: 4000, offerId: 14 },
    { id: 5, sku: 'A-5', price: 4000, offerId: 99 },
  ]
  const offers = [
    { id: 11, sku: 'A-1', price: 1000, archived: false },
    { id: 12, sku: 'A-2', price: 2500, archived: false },
    { id: 13, sku: 'A-3', price: 3000, archived: true },
    { id: 14, sku: 'A-4', price: 0, archived: false },
  ]

  it('by offer id: same, differs, archived, missing', () => {
    const plan = planPriceAlign(products, offers)
    expect(plan.same).toBe(1)
    expect(plan.diffs).toEqual([
      { sku: 'A-2', offerId: 12, keycrm: 2500, site: 2000 },
      { sku: 'A-4', offerId: 14, keycrm: 0, site: 4000 },
    ])
    expect(plan.archived).toEqual([{ sku: 'A-3', offerId: 13 }])
    expect(plan.missing).toEqual([{ sku: 'A-5', offerId: 99 }])
  })

  it('after the write the plan is empty', () => {
    const written = offers.map((o) => ({
      ...o,
      price: products.find((p) => p.offerId === o.id)!.price,
    }))
    expect(planPriceAlign(products, written).diffs).toEqual([])
  })

  it('--sku narrows the write', () => {
    const { diffs } = planPriceAlign(products, offers)
    expect(pickDiffs(diffs, ['A-4']).map((d) => d.sku)).toEqual(['A-4'])
    expect(pickDiffs(diffs, null)).toHaveLength(2)
  })
})
