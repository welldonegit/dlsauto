import { describe, expect, it } from 'vitest'

import { partTypeSearchNames } from './part-type-names'

describe('partTypeSearchNames (STAGE_RU_3)', () => {
  it('uk: the uk name + aliases, as before', () => {
    expect(partTypeSearchNames('Фара', 'Фара', ['фари'])).toEqual(['Фара', 'фари'])
  })
  it('ru: the ru name and the uk name + aliases', () => {
    expect(partTypeSearchNames('Двигатель', 'Двигун', ['мотор'])).toEqual([
      'Двигатель',
      'Двигун',
      'мотор',
    ])
  })
  it('ru without translation (fallback = uk): no duplicate', () => {
    expect(partTypeSearchNames('Двигун', 'Двигун')).toEqual(['Двигун'])
  })
  it('drops empty values', () => {
    expect(partTypeSearchNames(null, 'Капот', ['', undefined])).toEqual(['Капот'])
  })
})
