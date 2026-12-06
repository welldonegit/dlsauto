import { describe, expect, it } from 'vitest'

import { localePath } from './path'

describe('localePath (same page, other language)', () => {
  it('uk → ru adds the /ru prefix', () => {
    expect(localePath('/', 'ru')).toBe('/ru')
    expect(localePath('/catalog/dvyguny', 'ru')).toBe('/ru/catalog/dvyguny')
    expect(localePath('/product/kapot-L296-0028', 'ru')).toBe('/ru/product/kapot-L296-0028')
  })
  it('ru → uk drops it', () => {
    expect(localePath('/ru', 'uk')).toBe('/')
    expect(localePath('/ru/checkout', 'uk')).toBe('/checkout')
  })
  it('handles the internal /uk rewrite path', () => {
    expect(localePath('/uk/contacts', 'ru')).toBe('/ru/contacts')
    expect(localePath('/uk', 'uk')).toBe('/')
  })
  it('same language keeps the page; /rufoo is not a locale prefix', () => {
    expect(localePath('/ru/about', 'ru')).toBe('/ru/about')
    expect(localePath('/rules', 'ru')).toBe('/ru/rules')
  })
})
