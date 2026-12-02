import { describe, expect, it } from 'vitest'

import { normalizeShippingQuery } from './normalize'

describe('normalizeShippingQuery (city/warehouse autocomplete, owner 02.12)', () => {
  it('is case-insensitive', () => {
    const want = 'дніпро'
    expect(normalizeShippingQuery('дніпро')).toBe(want)
    expect(normalizeShippingQuery('ДНІПРО')).toBe(want)
    expect(normalizeShippingQuery('Дніпро')).toBe(want)
    expect(normalizeShippingQuery('ДнІпРо')).toBe(want)
  })

  it('trims surrounding whitespace and collapses repeats', () => {
    expect(normalizeShippingQuery('  Дніпро  ')).toBe('дніпро')
    expect(normalizeShippingQuery('кривий  ріг')).toBe('кривий ріг')
    expect(normalizeShippingQuery('кривий\tріг')).toBe('кривий ріг')
  })

  it('folds apostrophe variants to one glyph', () => {
    const want = "кам'янське"
    expect(normalizeShippingQuery('Кам’янське')).toBe(want) // U+2019
    expect(normalizeShippingQuery('Камʼянське')).toBe(want) // U+02BC
    expect(normalizeShippingQuery('Кам`янське')).toBe(want) // U+0060
    expect(normalizeShippingQuery("Кам'янське")).toBe(want) // U+0027
    // all variants normalize to the same string → one cache key, one result set
    const forms = ['Кам’янське', 'Камʼянське', 'Кам`янське', "Кам'янське"]
    expect(new Set(forms.map(normalizeShippingQuery)).size).toBe(1)
  })

  it('warehouse names and queries normalize the same way (branch filter)', () => {
    // a branch name with the typographic apostrophe matches a plain-quote query
    expect(normalizeShippingQuery('Відділення №12 (вул. Кам’янська)')).toContain("кам'янська")
    expect(normalizeShippingQuery("КАМ'ЯНСЬКА")).toBe("кам'янська")
  })
})
