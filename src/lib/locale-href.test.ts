import { describe, expect, it } from 'vitest'

import { localizeHref } from './locale-href'
import { socialHrefFor } from './social'

describe('localizeHref (STAGE_RU_5B)', () => {
  it('ru: an internal page address gets the /ru prefix', () => {
    expect(localizeHref('/contacts', 'ru')).toBe('/ru/contacts')
    expect(localizeHref('/catalog/dvyguny?brand=ford', 'ru')).toBe('/ru/catalog/dvyguny?brand=ford')
    expect(localizeHref('/about#team', 'ru')).toBe('/ru/about#team')
    expect(localizeHref('/', 'ru')).toBe('/ru')
    expect(localizeHref('/?q=1', 'ru')).toBe('/ru?q=1')
    expect(localizeHref('/#faq', 'ru')).toBe('/ru#faq')
  })

  it('ru: already under /ru — unchanged (no double prefix)', () => {
    for (const h of ['/ru', '/ru/delivery', '/ru?x=1', '/ru#a', '/ru/catalog?b=1'])
      expect(localizeHref(h, 'ru')).toBe(h)
    // a page that merely starts with "ru" is still a uk page
    expect(localizeHref('/rules', 'ru')).toBe('/ru/rules')
  })

  it('ru: external, anchors, tel, mailto, messengers — unchanged', () => {
    for (const h of [
      'https://prom.ua/c123',
      'http://example.com/x',
      '//cdn.example.com/a',
      '#contacts',
      'tel:+380671234567',
      'mailto:info@example.com',
      'viber://chat?number=%2B380671234567',
      'https://t.me/dlsauto',
      '',
    ])
      expect(localizeHref(h, 'ru')).toBe(h)
  })

  it('ru: files and non-page paths — unchanged', () => {
    for (const h of [
      '/api/media/file/a.jpg',
      '/api',
      '/admin',
      '/admin/collections/products',
      '/_next/static/x.js',
      '/images/contacts-gate.jpg',
      '/docs/oferta.pdf',
      '/sitemap/0.xml',
    ])
      expect(localizeHref(h, 'ru')).toBe(h)
  })

  it('uk: always unchanged', () => {
    for (const h of ['/contacts', '/', 'https://prom.ua', '#a', 'tel:+380', '/ru/x'])
      expect(localizeHref(h, 'uk')).toBe(h)
  })
})

describe('socialHrefFor (STAGE_RU_5B)', () => {
  it('settings link: unset → null, external unchanged, internal keeps the language', () => {
    expect(socialHrefFor('', 'ru')).toBeNull()
    expect(socialHrefFor('#', 'ru')).toBeNull()
    expect(socialHrefFor('https://t.me/dlsauto', 'ru')).toBe('https://t.me/dlsauto')
    expect(socialHrefFor('viber://chat?number=%2B380', 'ru')).toBe('viber://chat?number=%2B380')
    expect(socialHrefFor('/contacts', 'ru')).toBe('/ru/contacts')
    expect(socialHrefFor('/contacts', 'uk')).toBe('/contacts')
  })
})
