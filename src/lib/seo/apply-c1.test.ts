import { describe, expect, it } from 'vitest'

import { planSeoC1 } from './apply-c1'
import { SEO_DEFAULTS, SEO_DEFAULTS_BEFORE_C1 } from './templates'

const OLD = SEO_DEFAULTS_BEFORE_C1.productDescription!
const OLD_SOLD = SEO_DEFAULTS_BEFORE_C1.productSoldDescription!

describe('planSeoC1', () => {
  it('replaces the old text in both locales', () => {
    const { lines, updates } = planSeoC1({
      uk: { productDescription: OLD, productSoldDescription: OLD_SOLD },
      ru: { productDescription: OLD, productSoldDescription: null },
    })
    expect(lines.every((l) => l.status === 'change')).toBe(true)
    expect(updates.uk.productDescription).toBe(SEO_DEFAULTS.productDescription)
    expect(updates.ru.productSoldDescription).toBe(SEO_DEFAULTS.productSoldDescription)
  })

  it('a repeated run changes nothing', () => {
    const { lines, updates } = planSeoC1({
      uk: {
        productDescription: SEO_DEFAULTS.productDescription,
        productSoldDescription: SEO_DEFAULTS.productSoldDescription,
      },
    })
    expect(lines.every((l) => l.status === 'done')).toBe(true)
    expect(updates).toEqual({})
  })

  it('leaves a hand-edited template alone', () => {
    const { lines, updates } = planSeoC1({ uk: { productDescription: 'Свій текст {name}' } })
    expect(lines.find((l) => l.key === 'productDescription')?.status).toBe('skipped')
    expect(updates.uk?.productDescription).toBeUndefined()
  })
})
