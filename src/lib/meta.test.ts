import { describe, expect, it } from 'vitest'

import { coreMetadata, localeAlternates, localeRobots, ruIndexed } from './meta'

const base = { path: '/brand/ford', title: 'T', description: 'D' }

describe('ru indexing by the language switcher (SEO C1)', () => {
  it('is open only when the switcher is on', () => {
    expect(ruIndexed({ showLanguageSwitcher: true })).toBe(true)
    expect(ruIndexed({ showLanguageSwitcher: false })).toBe(false)
    expect(ruIndexed({ showLanguageSwitcher: null })).toBe(false)
    expect(ruIndexed(null)).toBe(false)
  })

  it('closed: /ru gets noindex (follow), uk stays indexable, no hreflang anywhere', () => {
    const ru = coreMetadata({ ...base, locale: 'ru', ruOpen: false })
    const uk = coreMetadata({ ...base, locale: 'uk', ruOpen: false })
    expect(ru.robots).toEqual({ index: false, follow: true })
    expect(uk.robots).toBeUndefined()
    expect(ru.alternates?.languages).toBeUndefined()
    expect(uk.alternates?.languages).toBeUndefined()
    // canonical stays self-referencing on both
    expect(ru.alternates?.canonical).toBe('/ru/brand/ford')
    expect(uk.alternates?.canonical).toBe('/brand/ford')
  })

  it('open: as before — uk/ru/x-default, no robots override', () => {
    const ru = coreMetadata({ ...base, locale: 'ru', ruOpen: true })
    expect(ru.robots).toBeUndefined()
    expect(ru.alternates?.languages).toEqual({
      uk: '/brand/ford',
      ru: '/ru/brand/ford',
      'x-default': '/brand/ford',
    })
  })

  it('home path maps to /ru; paginated canonical keeps ?page', () => {
    expect(localeAlternates('ru', '/', true).languages).toMatchObject({ ru: '/ru' })
    const p = coreMetadata({ ...base, locale: 'ru', ruOpen: false, page: 2 })
    expect(p.alternates?.canonical).toBe('/ru/brand/ford?page=2')
    expect(localeRobots('uk', false)).toBeUndefined()
  })
})
