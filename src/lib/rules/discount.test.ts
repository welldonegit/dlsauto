import { describe, expect, it, vi } from 'vitest'

import {
  discountPercent,
  isOnSale,
  OLD_PRICE_NOT_ABOVE,
  OLD_PRICE_NOT_WHOLE,
  onSaleForWrite,
  showOldPriceHint,
  validateOldPrice,
} from './discount'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

describe('isOnSale / discountPercent', () => {
  it('on sale only when the old price is above a positive price', () => {
    expect(isOnSale(900, 1000)).toBe(true)
    expect(isOnSale(1000, 1000)).toBe(false)
    expect(isOnSale(1200, 1000)).toBe(false)
    expect(isOnSale(900, null)).toBe(false)
    expect(isOnSale(900, undefined)).toBe(false)
    expect(isOnSale(0, 1000)).toBe(false)
  })

  it('«−N%» = round((old − price) / old × 100)', () => {
    expect(discountPercent(900, 1000)).toBe(10)
    // the migrated 20 % of 5589 → old 6986 → still −20 %
    expect(discountPercent(5589, 6986)).toBe(20)
    expect(discountPercent(2000, 2353)).toBe(15)
    expect(discountPercent(999, 1000)).toBe(0)
    expect(isOnSale(999, 1000)).toBe(false)
    expect(discountPercent(1000, 1000)).toBe(0)
    expect(discountPercent(1200, 1000)).toBe(0)
  })
})

describe('a discount under 1 % is no discount', () => {
  it('7000 / 6990 → 0 % → not on sale (no «−0%»)', () => {
    expect(discountPercent(6990, 7000)).toBe(0)
    expect(isOnSale(6990, 7000)).toBe(false)
    expect(onSaleForWrite({ price: 6990 }, { oldPrice: 7000 })).toBe(false)
  })
  it('7000 / 6930 → 1 % → on sale', () => {
    expect(discountPercent(6930, 7000)).toBe(1)
    expect(isOnSale(6930, 7000)).toBe(true)
    expect(onSaleForWrite({ price: 6930 }, { oldPrice: 7000 })).toBe(true)
  })
})

describe('showOldPriceHint (admin, same rule as the discount)', () => {
  it('old price set, no discount shown → hint', () => {
    expect(showOldPriceHint(6990, 7000)).toBe(true)
    expect(showOldPriceHint(7000, 7000)).toBe(true)
  })
  it('discount shown or no old price → no hint', () => {
    expect(showOldPriceHint(6930, 7000)).toBe(false)
    expect(showOldPriceHint(7000, null)).toBe(false)
    expect(showOldPriceHint(7000, undefined)).toBe(false)
  })
})

describe('validateOldPrice', () => {
  it('passes empty', () => {
    expect(validateOldPrice(null, { siblingData: { price: 900 } })).toBe(true)
    expect(validateOldPrice(undefined, { siblingData: { price: 900 } })).toBe(true)
  })

  it('a changed old price must be above the price and whole', () => {
    expect(validateOldPrice(1000, { previousValue: null, siblingData: { price: 900 } })).toBe(true)
    expect(validateOldPrice(900, { previousValue: null, siblingData: { price: 900 } })).toBe(
      OLD_PRICE_NOT_ABOVE,
    )
    expect(validateOldPrice(800, { previousValue: 1000, siblingData: { price: 900 } })).toBe(
      OLD_PRICE_NOT_ABOVE,
    )
    expect(validateOldPrice(999.5, { previousValue: null, siblingData: { price: 900 } })).toBe(
      OLD_PRICE_NOT_WHOLE,
    )
  })

  it('an unchanged old price passes whatever the price (KeyCRM, prom:sync, other fields)', () => {
    // KeyCRM raised the price over the stored old price: Payload validates the
    // merged doc — value = stored oldPrice, previousValue = the same.
    expect(validateOldPrice(1000, { previousValue: 1000, siblingData: { price: 1200 } })).toBe(true)
    expect(validateOldPrice(1000, { previousValue: 1000, siblingData: { price: 1000 } })).toBe(true)
  })
})

describe('onSaleForWrite', () => {
  const stored = { price: 900, oldPrice: 1000 }
  it('a price-only write recomputes from the stored old price', () => {
    expect(onSaleForWrite({ price: 1200 }, stored)).toBe(false)
    expect(onSaleForWrite({ price: 950 }, stored)).toBe(true)
    expect(onSaleForWrite({ price: 1000 }, stored)).toBe(false)
  })
  it('an old-price write, clearing included', () => {
    expect(onSaleForWrite({ oldPrice: null }, stored)).toBe(false)
    expect(onSaleForWrite({ oldPrice: 1500 }, { price: 1200, oldPrice: null })).toBe(true)
  })
  it('create: no original doc', () => {
    expect(onSaleForWrite({ price: 900, oldPrice: 1000 }, null)).toBe(true)
    expect(onSaleForWrite({ price: 900 }, undefined)).toBe(false)
  })
})

/**
 * The wiring in the Products collection: every price write (the KeyCRM round
 * `payload.update({ data: { price } })` in `src/lib/keycrm/prices.ts`,
 * `prom:sync`, both imports, the admin) runs the collection beforeChange hook
 * and the field validator — no raw `UPDATE … price` exists in the code.
 */
describe('Products: onSale hook and oldPrice validator', async () => {
  const { Products } = await import('@/payload/collections/Products')
  type AnyField = { name?: string; fields?: AnyField[]; validate?: unknown }
  const flat = (fs: AnyField[]): AnyField[] =>
    fs.flatMap((f) => (f.fields ? [f, ...flat(f.fields)] : [f]))
  const oldPriceField = flat(Products.fields as AnyField[]).find((f) => f.name === 'oldPrice')
  const validate = oldPriceField?.validate as (v: unknown, o: object) => true | string
  const hook = Products.hooks!.beforeChange![0] as (a: object) => Record<string, unknown>
  const run = (data: Record<string, unknown>, originalDoc?: Record<string, unknown>) =>
    hook({
      data: { ...data },
      originalDoc,
      operation: originalDoc ? 'update' : 'create',
      context: {},
      req: {},
    })

  it('the KeyCRM price write passes with oldPrice ≤ the new price and clears onSale', () => {
    const doc = { price: 900, oldPrice: 1000, onSale: true, lifecycle: 'open' }
    // payload.update({ data: { price: 1200 } }): Payload validates the merged doc
    expect(validate(1000, { previousValue: 1000, siblingData: { ...doc, price: 1200 } })).toBe(true)
    expect(run({ price: 1200 }, doc).onSale).toBe(false)
  })

  it('a price drop back under the old price turns the sale on again', () => {
    expect(run({ price: 950 }, { price: 1200, oldPrice: 1000, onSale: false }).onSale).toBe(true)
  })

  it('saving other fields keeps onSale in step; an admin edit of oldPrice is checked', () => {
    expect(run({ name: 'X' }, { price: 900, oldPrice: 1000 }).onSale).toBe(true)
    expect(validate(900, { previousValue: 1000, siblingData: { price: 900 } })).toBe(
      OLD_PRICE_NOT_ABOVE,
    )
  })

  it('create (seed, imports) computes onSale', () => {
    expect(run({ price: 2000, oldPrice: 2353 }).onSale).toBe(true)
    expect(run({ price: 2000 }).onSale).toBe(false)
  })
})
