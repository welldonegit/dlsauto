import { describe, expect, it } from 'vitest'

import { gtmLoaderScript, gtmNoscriptSrc } from './snippet'

describe('GTM snippet', () => {
  it('is the official loader with the container ID', () => {
    const s = gtmLoaderScript('GTM-ABC1234')
    expect(s).toContain("'gtm.start':new Date().getTime(),event:'gtm.js'")
    expect(s).toContain("j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl")
    expect(s).toContain('\'dataLayer\',"GTM-ABC1234")')
    expect(gtmNoscriptSrc('GTM-ABC1234')).toBe(
      'https://www.googletagmanager.com/ns.html?id=GTM-ABC1234',
    )
  })
})
