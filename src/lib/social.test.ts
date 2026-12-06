import { describe, expect, it } from 'vitest'

import { socialHref } from './social'

describe('socialHref', () => {
  it('keeps a real link', () => {
    expect(socialHref('https://t.me/dlsauto')).toBe('https://t.me/dlsauto')
    expect(socialHref(' viber://chat?number=%2B380 ')).toBe('viber://chat?number=%2B380')
  })
  it('empty, null and the # placeholder are «not set»', () => {
    expect(socialHref('')).toBeNull()
    expect(socialHref('  ')).toBeNull()
    expect(socialHref(null)).toBeNull()
    expect(socialHref(undefined)).toBeNull()
    expect(socialHref('#')).toBeNull()
  })
})
