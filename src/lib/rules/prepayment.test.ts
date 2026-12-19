import { describe, expect, it } from 'vitest'

import { prepaymentAmountValidate } from '@/payload/globals/Settings'

import { paymentMethods, prepaymentOffer } from './bulky'

// Owner 19.12: the prepayment line and method exist only with the switch on and
// an amount set; no fallback amount. Prod today: on, 3000 → nothing changes.
const cfg = { card: true, cod: true, account: true }
const methodsFor = (p: Parameters<typeof prepaymentOffer>[0]) =>
  paymentMethods({ ...cfg, prepayment: prepaymentOffer(p) !== null }, true, false)

describe('prepayment rule (product page, checkout, order)', () => {
  it('off → no prepayment, even with an amount', () => {
    expect(prepaymentOffer({ enabled: false, amount: 3000 })).toBeNull()
    expect(prepaymentOffer(null)).toBeNull()
    expect(methodsFor({ enabled: false, amount: 3000 }).prepayment).toBe(false)
  })

  it('on without an amount → no prepayment, no 3000 fallback', () => {
    expect(prepaymentOffer({ enabled: true, amount: null })).toBeNull()
    expect(prepaymentOffer({ enabled: true })).toBeNull()
    expect(prepaymentOffer({ enabled: true, amount: 0 })).toBeNull()
    expect(methodsFor({ enabled: true, amount: null }).prepayment).toBe(false)
  })

  it('on with an amount → that amount (prod: on, 3000)', () => {
    expect(prepaymentOffer({ enabled: true, amount: 3000 })).toBe(3000)
    expect(prepaymentOffer({ enabled: true, amount: 200 })).toBe(200)
    expect(methodsFor({ enabled: true, amount: 3000 }).prepayment).toBe(true)
    // small-only cart never gets prepayment
    expect(paymentMethods({ ...cfg, prepayment: true }, false).prepayment).toBe(false)
  })
})

describe('«Сума передплати» check in the admin', () => {
  const v = (value: unknown, enabled: boolean) =>
    prepaymentAmountValidate(value, { siblingData: { enabled } })

  it('off → the amount may be empty', () => {
    expect(v(null, false)).toBe(true)
    expect(v(undefined, false)).toBe(true)
    expect(v(3000, false)).toBe(true)
  })

  it('on without an amount → error', () => {
    expect(v(null, true)).toMatch(/Вкажіть суму/)
    expect(v(undefined, true)).toMatch(/Вкажіть суму/)
    expect(v(0, true)).toMatch(/більшою за 0/)
  })

  it('on with an amount → ok', () => {
    expect(v(3000, true)).toBe(true)
  })
})
