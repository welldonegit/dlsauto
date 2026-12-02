import { describe, expect, it } from 'vitest'

import {
  hasProductPhoto,
  PRODUCT_PLACEHOLDER,
  PRODUCT_PLACEHOLDER_CARD,
  productImageSrc,
} from './product-image'

describe('productImageSrc — photo or placeholder', () => {
  it('returns the real photo when present (variant is irrelevant)', () => {
    expect(productImageSrc('/media/card/part.webp')).toEqual({
      src: '/media/card/part.webp',
      isPlaceholder: false,
    })
    expect(productImageSrc('/media/x.webp', 'gallery').src).toBe('/media/x.webp')
  })

  it('falls back to the card placeholder by default for empty / blank / null / undefined', () => {
    for (const v of ['', '   ', null, undefined]) {
      expect(productImageSrc(v)).toEqual({ src: PRODUCT_PLACEHOLDER_CARD, isPlaceholder: true })
    }
  })

  it('uses the full placeholder for the gallery variant', () => {
    expect(productImageSrc(null, 'gallery')).toEqual({
      src: PRODUCT_PLACEHOLDER,
      isPlaceholder: true,
    })
  })

  it('hasProductPhoto is true only when at least one URL is non-empty', () => {
    expect(hasProductPhoto([])).toBe(false)
    expect(hasProductPhoto(['', '  ', null, undefined])).toBe(false)
    expect(hasProductPhoto(['', '/media/x.webp'])).toBe(true)
  })
})
