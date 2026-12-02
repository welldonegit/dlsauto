import { describe, expect, it } from 'vitest'

import { hasProductPhoto, PRODUCT_PLACEHOLDER, productImageSrc } from './product-image'

describe('productImageSrc — photo or placeholder', () => {
  it('returns the real photo when present', () => {
    expect(productImageSrc('/media/card/part.webp')).toEqual({
      src: '/media/card/part.webp',
      isPlaceholder: false,
    })
  })

  it('falls back to the placeholder for empty / blank / null / undefined', () => {
    for (const v of ['', '   ', null, undefined]) {
      expect(productImageSrc(v)).toEqual({ src: PRODUCT_PLACEHOLDER, isPlaceholder: true })
    }
  })

  it('hasProductPhoto is true only when at least one URL is non-empty', () => {
    expect(hasProductPhoto([])).toBe(false)
    expect(hasProductPhoto(['', '  ', null, undefined])).toBe(false)
    expect(hasProductPhoto(['', '/media/x.webp'])).toBe(true)
  })
})
