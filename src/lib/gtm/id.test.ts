import { describe, expect, it } from 'vitest'

import { normalizeGtmId, validateGtmId } from './id'

describe('GTM container ID (settings.gtmId)', () => {
  it('empty → no GTM, and the field may stay empty', () => {
    for (const v of [undefined, null, '', '   ']) {
      expect(normalizeGtmId(v)).toBeNull()
      expect(validateGtmId(v)).toBe(true)
    }
  })
  it('accepts the container form, trims and upper-cases', () => {
    expect(normalizeGtmId('GTM-ABC1234')).toBe('GTM-ABC1234')
    expect(normalizeGtmId('  gtm-abc1234 ')).toBe('GTM-ABC1234')
    expect(validateGtmId(' gtm-k9x2p7q')).toBe(true)
  })
  it('rejects anything else — GA4 / pixel IDs, junk, script injection', () => {
    for (const v of [
      'G-ABC1234',
      '1234567890',
      'GTM-',
      'GTM-AB',
      "GTM-ABC');alert(1)//",
      'GTM-ABC 123',
    ]) {
      expect(normalizeGtmId(v)).toBeNull()
      expect(validateGtmId(v)).toMatch(/GTM-XXXXXXX/)
    }
  })
})
