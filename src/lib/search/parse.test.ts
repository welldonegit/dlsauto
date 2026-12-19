import { describe, expect, it } from 'vitest'

import {
  applySynonyms,
  isNumberToken,
  isPureNumberQuery,
  parseQuery,
  type SearchRef,
} from './parse'

// Reference built from the seed (brands/models/part-types/categories + Р15 synonyms).
const REF: SearchRef = {
  synonyms: [
    { term: 'навара', replacement: 'Navara' },
    { term: 'гур', replacement: 'насос ГПК' },
    { term: 'приборка', replacement: 'панель приладів' },
  ],
  brands: [
    { slug: 'mitsubishi', name: 'Mitsubishi' },
    { slug: 'ford', name: 'Ford' },
    { slug: 'nissan', name: 'Nissan' },
    { slug: 'mazda', name: 'Mazda' },
    { slug: 'toyota', name: 'Toyota' },
  ],
  models: [
    {
      slug: 'l200-iv-2005',
      name: 'L200',
      brandSlug: 'mitsubishi',
      brandName: 'Mitsubishi',
      aliases: [],
    },
    {
      slug: 'navara-d40-2005',
      name: 'Navara',
      brandSlug: 'nissan',
      brandName: 'Nissan',
      aliases: ['Pathfinder'],
    },
    { slug: 'ranger-2006', name: 'Ranger', brandSlug: 'ford', brandName: 'Ford', aliases: [] },
    { slug: 'hilux', name: 'Hilux', brandSlug: 'toyota', brandName: 'Toyota', aliases: [] },
  ],
  partTypes: [
    { names: ['Фара', 'фара передня'], categorySlug: 'optyka' },
    { names: ['Генератор'], categorySlug: 'elektryka' },
    { names: ['Капот'], categorySlug: 'kuzovni' },
  ],
  categories: [
    { slug: 'optyka', name: 'Оптика' },
    { slug: 'elektryka', name: 'Електрика та електроніка' },
    { slug: 'kuzovni', name: 'Кузовні деталі' },
  ],
}

describe('isNumberToken', () => {
  it('detects part numbers, rejects years and short tokens', () => {
    expect(isNumberToken('3941038')).toBe(true) // digit-only OEM
    expect(isNumberToken('8301A')).toBe(true) // letter + digit
    expect(isNumberToken('MR554321')).toBe(true)
    expect(isNumberToken('2006')).toBe(false) // model year
    expect(isNumberToken('r16')).toBe(false) // too short (3)
    expect(isNumberToken('фара')).toBe(false)
    expect(isNumberToken('диск')).toBe(false)
  })
})

describe('applySynonyms', () => {
  it('replaces only whole-word terms (Р15)', () => {
    expect(applySynonyms('навара генератор', REF.synonyms)).toBe('Navara генератор')
    expect(applySynonyms('гур насос', REF.synonyms)).toBe('насос ГПК насос')
    expect(applySynonyms('гурт деталей', REF.synonyms)).toBe('гурт деталей') // not a whole word
  })
})

describe('parseQuery', () => {
  it('splits brand + model + category + words («фара L200»)', () => {
    const r = parseQuery('фара L200', REF)
    expect(r.brandSlug).toBe('mitsubishi')
    expect(r.modelSlug).toBe('l200-iv-2005')
    expect(r.categorySlug).toBe('optyka')
    expect(r.words).toContain('фара')
    expect(r.numberNorm).toBeUndefined()
  })

  it('does not mistake a model name with digits for a part number', () => {
    const r = parseQuery('L200', REF)
    expect(r.modelSlug).toBe('l200-iv-2005')
    expect(r.numberNorm).toBeUndefined()
  })

  it('applies a synonym before parsing («навара» → Navara model)', () => {
    const r = parseQuery('навара генератор', REF)
    expect(r.brandSlug).toBe('nissan')
    expect(r.modelSlug).toBe('navara-d40-2005')
    expect(r.categorySlug).toBe('elektryka')
    expect(r.words).toContain('генератор')
  })

  it('matches a model by its twin alias (Pathfinder → Navara)', () => {
    const r = parseQuery('фара Pathfinder', REF)
    expect(r.modelSlug).toBe('navara-d40-2005')
  })

  it('extracts a bare OEM number', () => {
    const r = parseQuery('3941038', REF)
    expect(r.numberNorm).toBe('3941038')
    expect(r.modelSlug).toBeUndefined()
    expect(r.words).toEqual([])
  })

  it('normalizes a formatted number and keeps the word («фара 8301-A»)', () => {
    const r = parseQuery('фара 8301-A', REF)
    expect(r.numberNorm).toBe('8301a')
    expect(r.categorySlug).toBe('optyka')
    expect(r.words).toContain('фара')
  })

  it('matches every generation of an ambiguously-named model', () => {
    const ambiguous: SearchRef = {
      ...REF,
      models: [
        ...REF.models,
        {
          slug: 'navara-d22-1997',
          name: 'Navara',
          brandSlug: 'nissan',
          brandName: 'Nissan',
          aliases: [],
        },
      ],
    }
    const r = parseQuery('навара генератор', ambiguous)
    expect(r.modelSlugs).toEqual(expect.arrayContaining(['navara-d40-2005', 'navara-d22-1997']))
    expect(r.modelSlugs).toHaveLength(2)
  })

  it('leaves an unknown brand as a plain word («капот тесла»)', () => {
    const r = parseQuery('капот тесла', REF)
    expect(r.brandSlug).toBeUndefined()
    expect(r.categorySlug).toBe('kuzovni')
    expect(r.words).toEqual(expect.arrayContaining(['капот', 'тесла']))
  })
})

describe('isPureNumberQuery (no fuzzy name matches for a bare number)', () => {
  const pure = (q: string) => isPureNumberQuery(parseQuery(q, REF))

  it('a bare article / OEM is a pure number («TD-0006» must not fuzzily hit «…TDI 0445…»)', () => {
    expect(pure('TD-0006')).toBe(true)
    expect(pure('0445010125')).toBe(true)
    expect(pure('  8301-A ')).toBe(true)
  })

  it('word and mixed queries keep the typo fallback', () => {
    expect(pure('навара генератор')).toBe(false)
    expect(pure('генератр')).toBe(false) // typo in a word
    expect(pure('генератор 0445010125')).toBe(false)
    expect(pure('L200 MR554321')).toBe(false)
  })
})
