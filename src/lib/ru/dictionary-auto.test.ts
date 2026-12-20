import { describe, expect, it } from 'vitest'

import { countProductsWithTerm, planDictionaryUpkeep, productTermIndex } from './dictionary-auto'

const index = [
  productTermIndex(['Кронштейн бампера Ford', 'Вживаний', 'Колір', 'чорний']),
  productTermIndex(['КРОНШТЕЙН у зборі', 'Новий']),
  productTermIndex(['Фара у', 'зборі']),
]

describe('countProductsWithTerm', () => {
  it('counts whole words and phrases, case-insensitive, never across fields', () => {
    expect(countProductsWithTerm(index, 'кронштейн')).toBe(2)
    expect(countProductsWithTerm(index, 'у зборі')).toBe(1)
    expect(countProductsWithTerm(index, 'кронш')).toBe(0)
  })
})

describe('planDictionaryUpkeep', () => {
  it('adds unknown words once, recounts unpublished rows only', () => {
    const rows = [
      { id: 1, term: 'кронштейн', replacement: null, published: false, productCount: 5 },
      { id: 2, term: 'фара', replacement: 'фара', published: true, productCount: null },
      { id: 3, term: 'новий', replacement: null, published: false, productCount: 1 },
    ]
    const p = planDictionaryUpkeep(
      new Map([
        ['кронштейн', 2],
        ['бампера', 1],
      ]),
      rows,
      index,
    )
    expect(p.create).toEqual([{ term: 'бампера', productCount: 1 }])
    expect(p.recount).toEqual([{ id: 1, productCount: 2 }])
  })
})
