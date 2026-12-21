import { describe, expect, it } from 'vitest'

import { getDictionary } from '@/i18n/dictionaries'
import { buildProductAutoDescVars, productAutoDescription } from '@/lib/auto-description'
import { partsLabel } from '@/lib/rules/plural'
import { POSITIONS, positionLabel, type Position } from '@/lib/rules/position'
import type { Brand, Category, Model, PartType, Product } from '@/payload-types'

import golden from './uk-golden-5b.fixture.json'
import {
  brandMeta,
  categoryMeta,
  conditionLabel,
  modelMeta,
  partTypeModelMeta,
  productMeta,
} from './templates'

/**
 * STAGE_RU_5B: words the code puts into descriptions and counters follow the page
 * language. uk — character for character what the code gave before the change
 * (`uk-golden-5b.fixture.json` was produced by the previous code, 7fb28ba, from
 * the same cases); ru — the expected Russian text.
 */

const brand = { name: 'Ford' } as Brand
const fits = ['Ranger', 'BT-50', 'Hilux', 'L200', 'Navara', 'Pathfinder'].map((n, i) => ({
  name: n,
  brand,
  yearFrom: 2000 + i,
  yearTo: 2010 + i,
}))
const p = (over: Partial<Record<string, unknown>>): Product =>
  ({
    sku: 'FR06-0003',
    name: 'Турбіна Ford Ranger 2.5',
    conditionLabel: 'used_checked',
    warrantyDays: 14,
    position: 'front-left',
    partType: { name: 'Турбіна' },
    model: { name: 'Ranger', brand, yearFrom: 2006, yearTo: 2012 },
    alsoFits: fits,
    price: 3200,
    oem: [{ number: '4943873' }],
    donor: { year: 2008, mileage: 180000 },
    pickupPoint: { name: 'Запоріжжя' },
    specValues: [{ label: 'Обʼєм', value: '2.5' }],
    ...over,
  }) as unknown as Product

const cases: Record<string, Product> = {
  a: p({}),
  b: p({ conditionLabel: 'new', position: 'pair', warrantyDays: 1 }),
  c: p({ conditionLabel: 'used_defects', position: 'both', warrantyDays: 3, model: null }),
  d: p({ conditionLabel: 'used', position: 'none', warrantyDays: 0, alsoFits: fits.slice(0, 2) }),
}
const G = golden as Record<string, unknown>
const ranger = { name: 'Ranger', yearFrom: 2006, yearTo: 2012 } as Model

describe('uk output unchanged (STAGE_RU_5B)', () => {
  for (const [k, prod] of Object.entries(cases)) {
    it(`auto description and product meta, case ${k}`, () => {
      const o = { cutoffHour: 15, locale: 'uk' } as const
      expect(productAutoDescription(null, prod, { ...o, sold: false })).toBe(G['auto-' + k])
      expect(productAutoDescription(null, prod, { ...o, sold: true })).toBe(G['autoSold-' + k])
      expect(productMeta(null, prod, { sold: false, pickupPoints: [], locale: 'uk' })).toEqual(
        G['meta-' + k],
      )
    })
  }

  it('condition, position and parts labels', () => {
    for (const v of ['used_checked', 'used', 'used_defects', 'new', null] as const)
      expect(conditionLabel(v, 'uk')).toBe(G['cond-' + v])
    for (const ps of POSITIONS) expect(positionLabel(ps.value, 'uk')).toBe(G['pos-' + ps.value])
    for (const n of [0, 1, 2, 3, 5, 11, 14, 21, 22, 104])
      expect(partsLabel(n, 'uk')).toBe(G['parts-' + n])
  })

  it('listing meta with the count', () => {
    expect(categoryMeta(null, { name: 'Двигуни' } as Category, partsLabel(84, 'uk'))).toEqual(G.cat)
    expect(brandMeta(null, brand, partsLabel(22, 'uk'))).toEqual(G.brand)
    expect(modelMeta(null, brand, ranger, partsLabel(53, 'uk'))).toEqual(G.model)
    expect(
      partTypeModelMeta(null, { name: 'Крило' } as PartType, brand, ranger, partsLabel(3, 'uk')),
    ).toEqual(G.ptm)
  })

  it('the uk dictionary positions are the POSITIONS labels (admin, Prom import)', () => {
    const dict = getDictionary('uk').position as Record<string, string>
    for (const ps of POSITIONS) expect(dict[ps.value]).toBe(ps.label)
    expect(Object.keys(dict).sort()).toEqual(POSITIONS.map((x) => x.value).sort())
  })
})

describe('ru words (STAGE_RU_5B)', () => {
  it('warranty in days with the Russian plural', () => {
    const w = (d: number) =>
      buildProductAutoDescVars(p({ warrantyDays: d }), { locale: 'ru' }).warranty
    expect(w(14)).toBe('14 дней')
    expect(w(1)).toBe('1 день')
    expect(w(3)).toBe('3 дня')
    expect(w(21)).toBe('21 день')
    expect(w(0)).toBe('')
  })

  it('position, condition and «и другие» in the auto description', () => {
    const tmpl = [
      'Расположение: {position}.',
      'Подходит также на: {alsoFits}.',
      'Состояние: {condition}.',
      'Гарантия: {warranty}.',
    ].join('\n')
    expect(
      productAutoDescription({ productAutoDescription: tmpl }, cases.a, {
        sold: false,
        locale: 'ru',
      }),
    ).toBe(
      'Расположение: передняя левая. Подходит также на: Ford Ranger 2000–2010, Ford BT-50 2001–2011, ' +
        'Ford Hilux 2002–2012, Ford L200 2003–2013, Ford Navara 2004–2014 и другие. ' +
        'Состояние: Б/у, проверенный. Гарантия: 14 дней.',
    )
  })

  it('product meta description', () => {
    const seo = {
      productDescription: '{partType} {position} на {car}, артикул {sku}. {condition}.',
    }
    expect(productMeta(seo, cases.a, { sold: false, locale: 'ru' }).description).toBe(
      'Турбіна передняя левая на Ford Ranger 2006–2012, артикул FR06-0003. Б/у, проверенный.',
    )
  })

  it('condition labels', () => {
    expect(conditionLabel('used_checked', 'ru')).toBe('Б/у, проверенный')
    expect(conditionLabel('used', 'ru')).toBe('Б/у')
    expect(conditionLabel('used_defects', 'ru')).toBe('Б/у, с дефектами')
    expect(conditionLabel('new', 'ru')).toBe('Новый')
    expect(conditionLabel(null, 'ru')).toBe('Б/у')
  })

  it('position labels', () => {
    const ru: Record<Position, string> = {
      'front-left': 'передняя левая',
      'front-right': 'передняя правая',
      'rear-left': 'задняя левая',
      'rear-right': 'задняя правая',
      left: 'левая',
      right: 'правая',
      front: 'передняя',
      rear: 'задняя',
      pair: 'комплект: левая + правая',
      both: 'подходит на обе стороны',
      driver: 'водительская',
      passenger: 'пассажирская',
      none: '—',
    }
    for (const ps of POSITIONS) expect(positionLabel(ps.value, 'ru')).toBe(ru[ps.value])
    expect(positionLabel(null, 'ru')).toBe('—')
  })

  it('listing meta count word', () => {
    expect(
      categoryMeta(null, { name: 'Двигатели' } as Category, partsLabel(84, 'ru')).description,
    ).toContain('84 детали')
  })
})
