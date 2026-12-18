import { describe, expect, it } from 'vitest'

import { needsPromPush, promPriceSkipped } from './prom-queue'

const prev = { id: 1, price: 1000, promId: '3100989299', reviewReasons: [] }

describe('Prom price queue (Р92)', () => {
  it('queues a price change of a product with a promId', () => {
    expect(needsPromPush({ ...prev, price: 1100 }, prev, 'update')).toBe(true)
  })
  it('not without a change, a promId, or on create', () => {
    expect(needsPromPush({ ...prev }, prev, 'update')).toBe(false)
    expect(needsPromPush({ ...prev, price: 1100, promId: ' ' }, prev, 'update')).toBe(false)
    expect(needsPromPush({ ...prev, price: 1100 }, undefined, 'create')).toBe(false)
  })
  it('not for «Ціна від» and a non-UAH listing (owner 18.12)', () => {
    expect(promPriceSkipped({ reviewReasons: ['price_from'] })).toBe(true)
    expect(promPriceSkipped({ reviewReasons: ['currency', 'markup'] })).toBe(true)
    expect(promPriceSkipped({ reviewReasons: ['no_photo'] })).toBe(false)
    expect(
      needsPromPush({ ...prev, price: 1100, reviewReasons: ['price_from'] }, prev, 'update'),
    ).toBe(false)
  })
})
