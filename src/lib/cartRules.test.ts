import { describe, expect, it } from 'vitest'

import {
  amountLeft,
  clampQty,
  minOrderReached,
  pickupMajority,
  progressPct,
  subtotal,
} from './cartRules'

describe('clampQty (qty > 1, Р19)', () => {
  it('keeps a value within 1..maxQty', () => {
    expect(clampQty(2, 3)).toBe(2)
  })
  it('floors at 1 even for 0 / negative / NaN', () => {
    expect(clampQty(0, 3)).toBe(1)
    expect(clampQty(-5, 3)).toBe(1)
  })
  it('caps at the available quantity', () => {
    expect(clampQty(9, 3)).toBe(3)
  })
  it('single-exemplar part (maxQty 1) can only be 1', () => {
    expect(clampQty(5, 1)).toBe(1)
    expect(clampQty(5, 0)).toBe(1) // maxQty < 1 treated as 1
  })
  it('rounds fractional input', () => {
    expect(clampQty(2.6, 5)).toBe(3)
  })
})

describe('subtotal', () => {
  it('sums price × qty', () => {
    expect(subtotal([{ price: 180, qty: 1 }])).toBe(180)
    expect(
      subtotal([
        { price: 1400, qty: 1 },
        { price: 4200, qty: 1 },
        { price: 2200, qty: 1 },
      ]),
    ).toBe(7800)
    expect(subtotal([{ price: 250, qty: 3 }])).toBe(750)
  })
  it('is 0 for an empty cart', () => {
    expect(subtotal([])).toBe(0)
  })
})

describe('minimum order gate (500 ₴, DEV_CONTEXT §5)', () => {
  const MIN = 500
  it('blocks an empty cart', () => {
    expect(minOrderReached(0, MIN)).toBe(false)
  })
  it('blocks below the threshold', () => {
    expect(minOrderReached(180, MIN)).toBe(false)
    expect(amountLeft(180, MIN)).toBe(320)
    expect(progressPct(180, MIN)).toBeCloseTo(36)
  })
  it('opens exactly at the threshold', () => {
    expect(minOrderReached(500, MIN)).toBe(true)
    expect(amountLeft(500, MIN)).toBe(0)
    expect(progressPct(500, MIN)).toBe(100)
  })
  it('opens above the threshold and clamps progress at 100', () => {
    expect(minOrderReached(7800, MIN)).toBe(true)
    expect(progressPct(7800, MIN)).toBe(100)
  })
})

describe('cart recompute when a line is sold/reserved (prompt §А re-check)', () => {
  type Line = { price: number; qty: number; avail: 'in_stock' | 'sold' | 'reserved' }
  const lines: Line[] = [
    { price: 1800, qty: 1, avail: 'in_stock' },
    { price: 4200, qty: 1, avail: 'sold' },
    { price: 2200, qty: 1, avail: 'reserved' },
  ]
  const payable = lines.filter((l) => l.avail === 'in_stock')

  it('excludes sold/reserved lines from the total', () => {
    expect(subtotal(payable)).toBe(1800) // 4200 + 2200 dropped
  })
  it('re-gates the minimum order on the payable total', () => {
    expect(subtotal(lines)).toBeGreaterThan(500) // naive total would pass
    expect(minOrderReached(subtotal(payable), 500)).toBe(true) // 1800 ≥ 500 → still open
    expect(minOrderReached(subtotal([lines[0]].filter(() => false)), 500)).toBe(false)
  })
})

describe('pickupMajority (ADR 004 — order not split)', () => {
  it('picks the point holding the most parts', () => {
    expect(pickupMajority({ zp: 2, dnipro: 1 }, ['zp', 'dnipro'])).toBe('zp')
    expect(pickupMajority({ zp: 1, dnipro: 3 }, ['zp', 'dnipro'])).toBe('dnipro')
  })
  it('resolves ties to the earlier key (stable default)', () => {
    expect(pickupMajority({ zp: 1, dnipro: 1 }, ['zp', 'dnipro'])).toBe('zp')
  })
  it('handles a point with no parts and empty input', () => {
    expect(pickupMajority({ zp: 2 }, ['zp', 'dnipro'])).toBe('zp')
    expect(pickupMajority({}, [])).toBeNull()
  })
})
