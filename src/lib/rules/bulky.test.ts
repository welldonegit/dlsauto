import { describe, expect, it } from 'vitest'

import { isBulky, paymentMethods } from './bulky'

describe('isBulky (product override over part-type flag)', () => {
  it('auto → follows the part type', () => {
    expect(isBulky('auto', true)).toBe(true)
    expect(isBulky('auto', false)).toBe(false)
    expect(isBulky(null, true)).toBe(true)
    expect(isBulky(undefined, undefined)).toBe(false)
  })
  it('override wins over the type', () => {
    expect(isBulky('bulky', false)).toBe(true)
    expect(isBulky('small', true)).toBe(false)
  })
})

describe('paymentMethods (bulky → no cash-on-delivery)', () => {
  const full = { card: true, cod: true, prepayment: true }

  it('small-only cart offers cash-on-delivery + card, never prepayment (§5)', () => {
    expect(paymentMethods(full, false)).toEqual({ card: true, cod: true, prepayment: false })
  })
  it('bulky present drops cash-on-delivery, keeps card + prepayment', () => {
    expect(paymentMethods(full, true)).toEqual({ card: true, cod: false, prepayment: true })
  })
  it('respects a disabled prepayment setting', () => {
    const noPrepay = { card: true, cod: true, prepayment: false }
    expect(paymentMethods(noPrepay, true)).toEqual({ card: true, cod: false, prepayment: false })
  })
})
