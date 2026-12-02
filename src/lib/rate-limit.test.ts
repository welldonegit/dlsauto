import { beforeEach, describe, expect, it } from 'vitest'

import { __resetRateLimit, checkRateLimit } from './rate-limit'

// STAGE_MONOPAY §8: order creation is rate-limited per address.
describe('checkRateLimit', () => {
  beforeEach(() => __resetRateLimit())

  it('allows up to the limit, then blocks within the window, and resets after it', () => {
    const key = 'order:1.2.3.4'
    const opts = { limit: 3, windowMs: 1000 }
    expect(checkRateLimit(key, { ...opts, now: 0 })).toBe(true)
    expect(checkRateLimit(key, { ...opts, now: 100 })).toBe(true)
    expect(checkRateLimit(key, { ...opts, now: 200 })).toBe(true)
    // 4th within the window → blocked.
    expect(checkRateLimit(key, { ...opts, now: 300 })).toBe(false)
    // A different address is unaffected.
    expect(checkRateLimit('order:9.9.9.9', { ...opts, now: 300 })).toBe(true)
    // After the window elapses the counter resets.
    expect(checkRateLimit(key, { ...opts, now: 1001 })).toBe(true)
  })
})
