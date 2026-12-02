import { describe, expect, it } from 'vitest'

import { productSlug } from './slug'

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1

describe('productSlug', () => {
  it('builds the slug from the name only — a trailing code appears once', () => {
    const slug = productSlug('Турбіна Ford Ranger 2.5 DiTC 16V / Mazda BT-50 2006-2012 4943873')
    expect(count(slug, '4943873')).toBe(1)
    expect(slug.endsWith('4943873')).toBe(true)
    // The old bug appended the temp sku (= the same code) → «…-4943873-4943873».
    expect(slug).not.toContain('4943873-4943873')
  })

  it('transliterates uk→latin and is idempotent', () => {
    const once = productSlug('Фара ліва галоген')
    expect(once).toBe('fara-liva-halohen')
    expect(productSlug(once)).toBe(once)
  })
})
