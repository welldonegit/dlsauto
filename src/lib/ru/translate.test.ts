import { describe, expect, it } from 'vitest'

import { applyCase, compileDict, translate } from './translate'

const rows = [
  ['задній', 'задний'],
  ['міст', 'мост'],
  ['у зборі', 'в сборе'],
  ['з', 'с'],
  ['диференціалом', 'дифференциалом'],
  ['двері', 'двери'],
  ['передні', 'передние'],
  ['ліві', 'левые'],
  ['піввісь', 'полуось'],
  ['задня', 'задняя'],
  ['ліва', 'левая'],
  ['фара', 'фара'],
  ['ліва передня', 'левая передняя'],
  ["з'єднання", 'соединение'],
].map(([term, replacement]) => ({ term, replacement, published: true }))

const dict = compileDict(rows)

describe('translate — stage examples', () => {
  it('rear axle', () => {
    expect(
      translate(
        'Задній міст у зборі з диференціалом Ford Ranger 2.5 DiTDCi 2006–2012 4932128',
        dict,
      ),
    ).toEqual({
      text: 'Задний мост в сборе с дифференциалом Ford Ranger 2.5 DiTDCi 2006–2012 4932128',
      missing: [],
      used: ['задній', 'міст', 'у зборі', 'з', 'диференціалом'],
    })
  })
  it('doors', () => {
    expect(translate('Двері передні, ліві Ford RANGER 06-12 2.5', dict).text).toBe(
      'Двери передние, левые Ford RANGER 06-12 2.5',
    )
  })
  it('half shaft', () => {
    expect(
      translate('Піввісь задня ліва Ford Ranger / Mazda BT-50 2006–2012 1474826', dict).text,
    ).toBe('Полуось задняя левая Ford Ranger / Mazda BT-50 2006–2012 1474826')
  })
})

describe('translate — rules', () => {
  it('keeps case: lower, Title, UPPER', () => {
    expect(translate('фара', dict).text).toBe('фара')
    expect(translate('Фара', dict).text).toBe('Фара')
    expect(translate('ФАРА ЛІВА', dict).text).toBe('ФАРА ЛЕВАЯ')
    expect(translate('ЗАДНІЙ МІСТ', dict).text).toBe('ЗАДНИЙ МОСТ')
  })
  it('longest phrase first', () => {
    expect(translate('Фара ліва передня', dict).text).toBe('Фара левая передняя')
    expect(translate('Фара ліва', dict).text).toBe('Фара левая')
  })
  it('a phrase never spans punctuation', () => {
    expect(translate('ліва, передня', dict)).toEqual({
      text: 'левая, передня',
      missing: ['передня'],
      used: ['ліва'],
    })
  })
  it('keeps spaces, punctuation, Latin and digits as they are', () => {
    const src = '  Ford  RANGER (06-12) 2.5 — 4932128; BT-50 / L200 №7 '
    expect(translate(src, dict)).toEqual({ text: src, missing: [], used: [] })
  })
  it('apostrophe variants meet one entry', () => {
    expect(translate('З’єднання', dict).text).toBe('Соединение')
    expect(translate('зʼєднання', dict).text).toBe('соединение')
  })
  it('missing: Cyrillic only, normalized, no repeats; never digits or Latin', () => {
    const r = translate('Кронштейн кронштейн КРОНШТЕЙН Д40 2шт Navara бампера', dict)
    expect(r.text).toBe('Кронштейн кронштейн КРОНШТЕЙН Д40 2шт Navara бампера')
    expect(r.missing).toEqual(['кронштейн', 'бампера'])
  })
  it('unpublished or untranslated rows are not used', () => {
    const d = compileDict([
      { term: 'фара', replacement: 'фара', published: false },
      { term: 'ліва', replacement: '', published: true },
    ])
    expect(translate('Фара ліва', d)).toEqual({
      text: 'Фара ліва',
      missing: ['фара', 'ліва'],
      used: [],
    })
  })
  it('a one-letter slash pair is one word («б/в» → «б/у»)', () => {
    const d = compileDict([
      { term: 'б/в', replacement: 'б/у', published: true },
      { term: 'в', replacement: 'в', published: true },
    ])
    expect(translate('Фара Ford б/в 4974255', d).text).toBe('Фара Ford б/у 4974255')
    expect(translate('Ліве/Праве', d).missing).toEqual(['ліве', 'праве'])
  })
  it('reports the dictionary terms it used, phrases as one term', () => {
    const d = compileDict([
      { term: 'фара', replacement: 'фара', published: true },
      { term: 'ліва', replacement: 'левая', published: true },
    ])
    expect(translate('Фара ліва, фара', d).used).toEqual(['фара', 'ліва'])
  })
  it('empty input', () => {
    expect(translate('', dict)).toEqual({ text: '', missing: [], used: [] })
    expect(translate(null, dict)).toEqual({ text: '', missing: [], used: [] })
  })
})

describe('compileDict', () => {
  it('hash depends only on published translated pairs, not on order', () => {
    const a = compileDict([...rows, { term: 'x', replacement: null, published: true }])
    const b = compileDict([...rows].reverse())
    expect(a.hash).toBe(b.hash)
    expect(compileDict(rows.slice(1)).hash).not.toBe(a.hash)
  })
  it('applyCase single capital letter → Title', () => {
    expect(applyCase('У', 'в')).toBe('В')
  })
})
