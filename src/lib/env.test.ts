import { afterEach, describe, expect, it, vi } from 'vitest'

import { isLocale } from '@/i18n/config'

import { getBuildSha, getSiteUrl, isProductionSite } from './env'

describe('smoke: env helpers', () => {
  it('getBuildSha returns a non-empty string', () => {
    expect(getBuildSha().length).toBeGreaterThan(0)
  })

  it('getSiteUrl returns a parseable URL', () => {
    expect(() => new URL(getSiteUrl())).not.toThrow()
  })
})

describe('smoke: i18n', () => {
  it('recognizes supported locales only', () => {
    expect(isLocale('uk')).toBe(true)
    expect(isLocale('ru')).toBe(true)
    expect(isLocale('en')).toBe(false)
    expect(isLocale(undefined)).toBe(false)
  })
})

// Launch prep (16.12): the indexing switch is separate from the host. Prod before
// the opening runs with SITE_ENV=prelaunch — same <DOMAIN> as production, closed.
describe('SITE_ENV: host and indexing', () => {
  afterEach(() => vi.unstubAllEnvs())

  const at = (siteEnv: string | undefined) => {
    vi.stubEnv('DOMAIN', 'dlsautorozborka.com')
    vi.stubEnv('SITE_ENV', siteEnv)
    return { url: getSiteUrl(), open: isProductionSite() }
  }

  it('production: main domain, open', () => {
    expect(at('production')).toEqual({ url: 'https://dlsautorozborka.com', open: true })
  })

  it('prelaunch: main domain, closed', () => {
    expect(at('prelaunch')).toEqual({ url: 'https://dlsautorozborka.com', open: false })
  })

  it('staging: stage subdomain, closed', () => {
    expect(at('staging')).toEqual({ url: 'https://stage.dlsautorozborka.com', open: false })
  })

  it('unset: main domain, closed (safe default outside compose)', () => {
    expect(at(undefined)).toEqual({ url: 'https://dlsautorozborka.com', open: false })
  })
})
