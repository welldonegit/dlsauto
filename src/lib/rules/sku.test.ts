import { describe, expect, it } from 'vitest'

import { MODELS } from '../../../scripts/seed/catalog-reference'

import {
  formatSku,
  isValidSku,
  isValidSkuPrefix,
  maxSkuSeq,
  mergePreviousSkus,
  nextSkuSeq,
  parseSku,
  SKU_PREFIX_TD,
  SKU_PREFIX_UNI,
  skuPrefixFor,
  TIRES_WHEELS_CATEGORY,
} from './sku'

describe('sku format', () => {
  it('formats with a 4-digit zero-padded sequence', () => {
    expect(formatSku('FR06', 1)).toBe('FR06-0001')
    expect(formatSku('TD', 142)).toBe('TD-0142')
    expect(formatSku('UNI', 1234)).toBe('UNI-1234')
  })

  it('validates the full article and the prefix', () => {
    expect(isValidSku('FR06-0001')).toBe(true)
    expect(isValidSku('TD-0001')).toBe(true)
    expect(isValidSku('FR06-1')).toBe(false) // not 4 digits
    expect(isValidSku('PROM-2703834567')).toBe(false) // legacy temp article
    expect(isValidSku('e01003x3db')).toBe(false) // legacy raw code
    expect(isValidSkuPrefix('X5E53')).toBe(true)
    expect(isValidSkuPrefix('TD')).toBe(true)
    expect(isValidSkuPrefix('TOOLONG')).toBe(false)
    expect(isValidSkuPrefix('ab')).toBe(false) // lowercase
  })

  it('parses articles and rejects legacy codes', () => {
    expect(parseSku('FR06-0007')).toEqual({ prefix: 'FR06', seq: 7 })
    expect(parseSku('PROM-123')).toBeNull()
  })
})

describe('sku uniqueness across the catalog', () => {
  const prefixes = MODELS.map((m) => m.skuPrefix)
  const all = [...prefixes, SKU_PREFIX_TD, SKU_PREFIX_UNI]

  it('every model prefix is well-formed and the shared ones too', () => {
    for (const p of all) expect(isValidSkuPrefix(p), p).toBe(true)
  })

  it('no two different models share a prefix', () => {
    expect(new Set(all).size).toBe(all.length)
  })

  it('no two DIFFERENT models share letters differing only by digits', () => {
    // Group prefixes by their letter stem (digits stripped) and by model name.
    const letters = (p: string) => p.replace(/[0-9]/g, '')
    const byLetters = new Map<string, Set<string>>()
    for (const m of MODELS) {
      const key = letters(m.skuPrefix)
      ;(byLetters.get(key) ?? byLetters.set(key, new Set()).get(key)!).add(m.name)
    }
    // A shared letter stem is allowed only within ONE model name (its generations).
    for (const [stem, names] of byLetters) {
      expect(names.size, `stem "${stem}" used by models ${[...names].join(', ')}`).toBe(1)
    }
  })
})

describe('skuPrefixFor', () => {
  it('tyres/disks always use TD regardless of model', () => {
    expect(skuPrefixFor({ categorySlug: TIRES_WHEELS_CATEGORY, modelPrefix: 'FR06' })).toBe('TD')
  })
  it('uses the model prefix when present', () => {
    expect(skuPrefixFor({ categorySlug: 'kuzovni-detali', modelPrefix: 'FR06' })).toBe('FR06')
  })
  it('falls back to UNI with no model', () => {
    expect(skuPrefixFor({ categorySlug: 'kpp-ta-rozdatky', modelPrefix: null })).toBe('UNI')
    expect(skuPrefixFor({})).toBe('UNI')
  })
})

describe('new-product generation', () => {
  it('next number is max existing + 1, ignoring legacy codes', () => {
    const skus = ['FR06-0001', 'FR06-0003', 'PROM-999', 'TD-0005']
    expect(maxSkuSeq(skus, 'FR06')).toBe(3)
    expect(formatSku('FR06', maxSkuSeq(skus, 'FR06') + 1)).toBe('FR06-0004')
    expect(formatSku('ND40', maxSkuSeq(skus, 'ND40') + 1)).toBe('ND40-0001') // empty prefix
  })

  it('a re-run assigns the same number (idempotent) — max is unchanged', () => {
    const skus = ['FR06-0001', 'FR06-0002', 'FR06-0003']
    // Nothing new added: the next free number stays stable.
    expect(maxSkuSeq(skus, 'FR06')).toBe(3)
  })
})

describe('redirect from an old article (previousSkus)', () => {
  it('keeps the old SKU so its URL 301s to the new one', () => {
    expect(mergePreviousSkus([], 'PROM-2703834567', 'FR06-0001')).toEqual(['PROM-2703834567'])
  })
  it('accumulates across several renames without duplicates', () => {
    expect(mergePreviousSkus(['OLD-1'], 'FR06-0001', 'FR06-0009')).toEqual(['OLD-1', 'FR06-0001'])
  })
  it('drops a reused SKU from the previous list while keeping the just-replaced one', () => {
    // Renaming FR06-0009 → FR06-0001 (a code reused): 0001 is current again (dropped
    // from previous), 0009 becomes the old address to redirect.
    expect(mergePreviousSkus(['FR06-0001'], 'FR06-0009', 'FR06-0001')).toEqual(['FR06-0009'])
  })
})

describe('next number of a prefix (owner 14.12)', () => {
  const products = ['FR06-0001', 'FR06-0124', 'ND40-0300', 'PROM-1']
  it('without import rows — as before: max of the products + 1', () => {
    expect(nextSkuSeq('FR06', products)).toBe(maxSkuSeq(products, 'FR06') + 1)
    expect(nextSkuSeq('FR06', products, [])).toBe(125)
    expect(nextSkuSeq('UNI', products)).toBe(1)
  })
  it('an article once given to an import row is never given again', () => {
    // FR06-0125…0127 went to drafts that were removed: the products are back to 0124.
    expect(nextSkuSeq('FR06', products, ['FR06-0125', 'FR06-0127'])).toBe(128)
  })
  it('import rows of another prefix do not count', () => {
    expect(nextSkuSeq('FR06', products, ['ND40-0999'])).toBe(125)
  })
  it('products above the issued ones win', () => {
    expect(nextSkuSeq('ND40', products, ['ND40-0010'])).toBe(301)
  })
  it('an article a product had before is never given again (owner 17.12)', () => {
    // B2500-0001…0003 moved to FR98: the prefix is empty now, the numbers are not free.
    const moved = ['B2500-0001', 'B2500-0002', 'B2500-0003', '5131153']
    expect(nextSkuSeq('B2500', [], [], moved)).toBe(4)
    expect(nextSkuSeq('FR06', products, ['FR06-0125'], ['FR06-0130'])).toBe(131)
  })
  it('previous articles of another prefix or legacy codes do not count', () => {
    expect(nextSkuSeq('FR06', products, [], ['FR98-0900', 'PROM-2712803081'])).toBe(125)
  })
})
