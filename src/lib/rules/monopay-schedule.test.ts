import { describe, expect, it } from 'vitest'

import { isSafetyCheckDue, MAX_CHECKS, safetyCheckDueAt } from './monopay-schedule'

// Owner-mandated: unit test for the attempt schedule (STAGE_MONOPAY §4).
describe('monopay safety-check schedule', () => {
  const createdAt = 0
  const validUntil = 3 * 60 * 60_000 // 3h validity

  it('due windows are 10 min, 30 min, and ~5 min before expiry', () => {
    expect(safetyCheckDueAt(createdAt, validUntil, 0)).toBe(10 * 60_000)
    expect(safetyCheckDueAt(createdAt, validUntil, 1)).toBe(30 * 60_000)
    expect(safetyCheckDueAt(createdAt, validUntil, 2)).toBe(validUntil - 5 * 60_000)
    expect(safetyCheckDueAt(createdAt, validUntil, 3)).toBeNull()
  })

  it('no check before 10 min', () => {
    expect(isSafetyCheckDue({ now: 9 * 60_000, createdAt, validUntil, checks: 0 })).toBe(false)
    expect(isSafetyCheckDue({ now: 10 * 60_000, createdAt, validUntil, checks: 0 })).toBe(true)
  })

  it('advances to the 30-min window only after the first check', () => {
    // At 25 min with one check already done, the 2nd is not yet due.
    expect(isSafetyCheckDue({ now: 25 * 60_000, createdAt, validUntil, checks: 1 })).toBe(false)
    expect(isSafetyCheckDue({ now: 30 * 60_000, createdAt, validUntil, checks: 1 })).toBe(true)
  })

  it('third check fires just before expiry', () => {
    expect(
      isSafetyCheckDue({ now: validUntil - 6 * 60_000, createdAt, validUntil, checks: 2 }),
    ).toBe(false)
    expect(
      isSafetyCheckDue({ now: validUntil - 5 * 60_000, createdAt, validUntil, checks: 2 }),
    ).toBe(true)
  })

  it('never calls the bank after the cap or once expired', () => {
    expect(
      isSafetyCheckDue({ now: validUntil - 60_000, createdAt, validUntil, checks: MAX_CHECKS }),
    ).toBe(false)
    // Expired → expiry path handles it, no bank call.
    expect(isSafetyCheckDue({ now: validUntil, createdAt, validUntil, checks: 2 })).toBe(false)
  })
})
