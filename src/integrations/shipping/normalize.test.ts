import { describe, expect, it } from 'vitest'

import { cityNameStartsWith, normalizeShippingQuery, warehouseMatches } from './normalize'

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

describe('cityNameStartsWith / warehouseMatches (owner 08.12)', () => {
  it('matches the start of a name, not the middle', () => {
    expect(cityNameStartsWith('Дніпро', 'дні')).toBe(true)
    expect(cityNameStartsWith("Кам'янське", 'КАМ’Я')).toBe(true)
    expect(cityNameStartsWith('Білгород-Дністровський', 'дні')).toBe(false)
  })
  it('a number matches the branch number exactly, else by the № in the text', () => {
    expect(warehouseMatches({ name: 'Відділення №12', number: '12' }, '№12')).toBe(true)
    expect(warehouseMatches({ name: 'Відділення №120', number: '120' }, '12')).toBe(false)
    expect(warehouseMatches({ name: 'Відділення №1: вул. Миру, 12', number: '1' }, '12')).toBe(
      false,
    )
    expect(warehouseMatches({ name: 'Відділення №12, вул. Миру' }, '12')).toBe(true)
    expect(warehouseMatches({ name: 'Відділення №125, вул. Миру' }, '12')).toBe(false)
  })
})
