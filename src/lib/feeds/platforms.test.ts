import { describe, expect, it } from 'vitest'

import { canSeeFeedsService, isStaff } from './platforms'

describe('«Фіди»: «Службове» by role (STAGE_FEEDS_SIMPLE)', () => {
  it('admin sees «Службове»', () => {
    expect(canSeeFeedsService({ role: 'admin' })).toBe(true)
  })
  it('manager does not see «Службове» but is staff (daily block)', () => {
    expect(canSeeFeedsService({ role: 'manager' })).toBe(false)
    expect(isStaff({ role: 'manager' })).toBe(true)
  })
  it('no user or no role — nothing', () => {
    expect(canSeeFeedsService(null)).toBe(false)
    expect(canSeeFeedsService(undefined)).toBe(false)
    expect(canSeeFeedsService({ role: null })).toBe(false)
    expect(canSeeFeedsService({})).toBe(false)
  })
})
