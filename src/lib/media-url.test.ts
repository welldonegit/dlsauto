import { afterEach, describe, expect, it, vi } from 'vitest'

import { productPhotoUrls } from '@/lib/feeds/keycrm-catalog'
import { productJsonLd } from '@/lib/seo/jsonld'
import type { Media, Product } from '@/payload-types'

import {
  hasDerivedThumb,
  mediaCacheControl,
  mediaUrl,
  siteMediaUrl,
  thumbOfCard,
  withMediaVersion,
} from './media-url'

// Browser cache of media (STAGE_SPEED_20, owner 09.12): site pages address a
// photo with `?v=<media updatedAt>` (served a year, immutable); feeds, sitemap,
// schema.org and OG keep the plain URL ending with the file extension (KeyCRM
// requires it), served with the short cache.

const updatedAt = '2026-12-09T10:00:00.000Z'
const v = Date.parse(updatedAt).toString(36)
const photo = {
  id: 1,
  url: '/api/media/file/p-1.jpg',
  mimeType: 'image/jpeg',
  updatedAt,
  sizes: {
    thumb: { url: '/api/media/file/p-1-400x400.webp' },
    card: { url: '/api/media/file/p-1-800x600.webp' },
    gallery: { url: null },
  },
} as unknown as Media

describe('media URLs: site pages are versioned', () => {
  it('picks the first existing variant and appends ?v=<updatedAt>', () => {
    expect(siteMediaUrl(photo, ['card'])).toBe(`/api/media/file/p-1-800x600.webp?v=${v}`)
    expect(siteMediaUrl(photo, ['gallery', 'card'])).toBe(`/api/media/file/p-1-800x600.webp?v=${v}`)
    expect(siteMediaUrl(photo)).toBe(`/api/media/file/p-1.jpg?v=${v}`)
  })

  it('a changed record (crop / focal edit) gets a new address', () => {
    const edited = { ...photo, updatedAt: '2026-12-10T08:30:00.000Z' } as Media
    expect(siteMediaUrl(edited, ['thumb'])).not.toBe(siteMediaUrl(photo, ['thumb']))
  })

  it('no or bad date → plain URL (short cache, never a stale long one)', () => {
    expect(withMediaVersion('/a.webp', null)).toBe('/a.webp')
    expect(withMediaVersion('/a.webp', 'not a date')).toBe('/a.webp')
    expect(withMediaVersion('/a.webp?x=1', updatedAt)).toBe(`/a.webp?x=1&v=${v}`)
    expect(siteMediaUrl(null)).toBeNull()
    expect(siteMediaUrl(5)).toBeNull()
  })

  it('mediaUrl stays plain', () => {
    expect(mediaUrl(photo, ['card'])).toBe('/api/media/file/p-1-800x600.webp')
  })
})

describe('media URLs: feeds and schema.org are not versioned', () => {
  afterEach(() => vi.unstubAllEnvs())
  const product = {
    id: 7,
    sku: 'FR-0001',
    name: 'Генератор',
    status: 'in_stock',
    quantity: 1,
    inReserve: 0,
    price: 1000,
    photos: [photo],
  } as unknown as Product

  it('feed photo links (Prom, Google, KeyCRM) end with the file extension', () => {
    const urls = productPhotoUrls(product, 'https://example.com')
    expect(urls).toEqual(['https://example.com/api/media/file/p-1.jpg'])
    for (const u of urls) expect(u).not.toContain('?')
  })

  it('schema.org Product images carry no ?v', () => {
    vi.stubEnv('DOMAIN', 'example.com')
    vi.stubEnv('SITE_ENV', 'production')
    const ld = productJsonLd({ product, availability: 'in_stock', canonicalPath: '/product/x' })
    const images = ld.image as string[]
    expect(images.length).toBeGreaterThan(0)
    for (const u of images) expect(u).not.toContain('?')
  })
})

describe('media file browser cache', () => {
  it('served with ?v — a year, immutable; without — an hour', () => {
    expect(mediaCacheControl(200, true)).toBe('public, max-age=31536000, immutable')
    expect(mediaCacheControl(206, true)).toBe('public, max-age=31536000, immutable')
    expect(mediaCacheControl(200, false)).toBe('public, max-age=3600')
  })
  it('errors (missing file, 4xx/5xx) are never cached', () => {
    for (const s of [400, 403, 404, 416, 500]) {
      expect(mediaCacheControl(s, true)).toBe('no-store')
      expect(mediaCacheControl(s, false)).toBe('no-store')
    }
  })
})

describe('card srcset: the 400 square next to the 800 card (STAGE_SPEED_20)', () => {
  it('derives the thumb address and keeps the version', () => {
    expect(thumbOfCard(`/api/media/file/p-1-800x600.webp?v=${v}`)).toBe(
      `/api/media/file/p-1-400x400.webp?v=${v}`,
    )
    expect(thumbOfCard('/api/media/file/p-1.jpg')).toBeNull()
  })
  it('offered only when the record really has that thumb', () => {
    expect(hasDerivedThumb(photo)).toBe(true)
    const odd = {
      ...photo,
      sizes: { ...photo.sizes, thumb: { url: '/api/media/file/x-400x400.webp' } },
    }
    expect(hasDerivedThumb(odd as Media)).toBe(false)
    const noThumb = { ...photo, sizes: { card: photo.sizes?.card } }
    expect(hasDerivedThumb(noThumb as Media)).toBe(false)
  })
})
