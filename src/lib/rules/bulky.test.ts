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

describe('paymentMethods (bulky → no cash-on-delivery; «на рахунок» always; card only with monoPay)', () => {
  const full = { card: true, cod: true, account: true, prepayment: true }

  it('small-only cart: cash-on-delivery + «на рахунок», never prepayment, no card without monoPay', () => {
    expect(paymentMethods(full, false)).toEqual({
      card: false,
      cod: true,
      account: true,
      prepayment: false,
    })
  })
  it('bulky present: drops cash-on-delivery, keeps «на рахунок» + prepayment', () => {
    expect(paymentMethods(full, true)).toEqual({
      card: false,
      cod: false,
      account: true,
      prepayment: true,
    })
  })
  it('online card is offered only when monoPay is configured', () => {
    expect(paymentMethods(full, false, true)).toEqual({
      card: true,
      cod: true,
      account: true,
      prepayment: false,
    })
    expect(paymentMethods(full, true, true).card).toBe(true)
  })
  it('respects a disabled prepayment setting', () => {
    const noPrepay = { card: true, cod: true, account: true, prepayment: false }
    expect(paymentMethods(noPrepay, true)).toEqual({
      card: false,
      cod: false,
      account: true,
      prepayment: false,
    })
  })
})
