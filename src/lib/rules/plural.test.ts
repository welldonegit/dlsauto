import { describe, expect, it } from 'vitest'

import { getDictionary } from '@/i18n/dictionaries'

import { partsLabel, partsWord, pluralRu, pluralUk, pluralWord } from './plural'

describe('partsWord (Ukrainian plural)', () => {
  it('one form', () => {
    expect(partsWord(1, 'uk')).toBe('деталь')
    expect(partsWord(21, 'uk')).toBe('деталь')
  })
  it('few form', () => {
    expect(partsWord(2, 'uk')).toBe('деталі')
    expect(partsWord(4, 'uk')).toBe('деталі')
    expect(partsWord(33, 'uk')).toBe('деталі')
  })
  it('many form', () => {
    expect(partsWord(5, 'uk')).toBe('деталей')
    expect(partsWord(11, 'uk')).toBe('деталей') // 11..14 are always "many"
    expect(partsWord(12, 'uk')).toBe('деталей')
    expect(partsWord(0, 'uk')).toBe('деталей')
  })
  it('formats count + word', () => {
    expect(partsLabel(85, 'uk')).toBe('85 деталей')
    expect(partsLabel(1, 'uk')).toBe('1 деталь')
  })
})

// STAGE_RU_4: 1, 2–4, 5–20, 21, 22, 25, 101, 111 in both languages.
const CASES: [number, 'one' | 'few' | 'many'][] = [
  [1, 'one'],
  [2, 'few'],
  [3, 'few'],
  [4, 'few'],
  ...Array.from({ length: 16 }, (_, i) => [i + 5, 'many'] as [number, 'many']),
  [21, 'one'],
  [22, 'few'],
  [25, 'many'],
  [101, 'one'],
  [111, 'many'],
]
const form = (n: number, pick: typeof pluralUk) => pick(n, 'one', 'few', 'many')

describe('pluralUk / pluralRu — the same numbers', () => {
  for (const [n, want] of CASES) {
    it(`${n} → ${want}`, () => {
      expect(form(n, pluralUk)).toBe(want)
      expect(form(n, pluralRu)).toBe(want)
    })
  }
})

describe('dictionary forms', () => {
  it('ru: деталь / детали / деталей', () => {
    expect(partsLabel(1, 'ru')).toBe('1 деталь')
    expect(partsLabel(3, 'ru')).toBe('3 детали')
    expect(partsLabel(53, 'ru')).toBe('53 детали')
    expect(partsLabel(111, 'ru')).toBe('111 деталей')
  })
  it('reviews and days, uk and ru', () => {
    const uk = getDictionary('uk').plural
    const ru = getDictionary('ru').plural
    expect(pluralWord('uk', 2, uk.reviews)).toBe('відгуки')
    expect(pluralWord('ru', 2, ru.reviews)).toBe('отзыва')
    expect(pluralWord('ru', 25, ru.reviews)).toBe('отзывов')
    expect(pluralWord('uk', 14, uk.days)).toBe('днів')
    expect(pluralWord('ru', 14, ru.days)).toBe('дней')
    expect(pluralWord('ru', 22, ru.days)).toBe('дня')
  })
})
