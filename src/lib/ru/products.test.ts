import { describe, expect, it } from 'vitest'

import {
  attrsStampOf,
  buildRuData,
  latinDigitTokens,
  nameStampOf,
  planProductRu,
  ukHash,
  type ProductLocaleDoc,
} from './products'
import { compileDict } from './translate'

const dict = compileDict(
  [
    ['фара', 'фара'],
    ['ліва', 'левая'],
    ['вживаний', 'б/у'],
    ['колір', 'цвет'],
    ['чорний', 'черный'],
  ].map(([term, replacement]) => ({ term, replacement, published: true })),
)

const uk: ProductLocaleDoc = {
  id: 1,
  sku: 'FR-1',
  slug: 'fara-liva',
  name: 'Фара ліва Ford',
  conditionText: 'Вживаний',
  specs: [{ id: 's1', label: 'Колір', value: 'чорний' }],
  specValues: [{ id: 'v1', key: 'volume', label: 'Обʼєм', value: '2.5' }],
  ruAuto: null,
}
const ruProm: ProductLocaleDoc = {
  id: 1,
  name: 'Фара левая Форд (Prom)',
  conditionText: 'Вживаний',
  specs: [{ id: 's1', label: 'Колір', value: 'чорний' }],
  specValues: [{ id: 'v1', label: null, value: null }],
}

describe('planProductRu', () => {
  it('translates both groups from uk, also over a ru from Prom', () => {
    const p = planProductRu(uk, ruProm, dict)
    expect(p.changes).toEqual([
      { field: 'name', from: 'Фара левая Форд (Prom)', to: 'Фара левая Ford' },
      { field: 'conditionText', from: 'Вживаний', to: 'Б/у' },
      { field: 'specs.s1.label', from: 'Колір', to: 'Цвет' },
      { field: 'specs.s1.value', from: 'чорний', to: 'черный' },
    ])
    expect(p.ruAuto.to).toEqual({
      nameMode: 'auto',
      nameStamp: nameStampOf(uk, dict),
      attrsMode: 'auto',
      attrsStamp: attrsStampOf(uk, dict),
    })
    expect(p.write).toBe(true)
  })

  it('after the write a repeated plan does nothing', () => {
    const first = planProductRu(uk, ruProm, dict)
    const ukAfter = { ...uk, ruAuto: first.ruAuto.to }
    const ruAfter: ProductLocaleDoc = {
      ...ruProm,
      name: 'Фара левая Ford',
      conditionText: 'Б/у',
      specs: [{ id: 's1', label: 'Цвет', value: 'черный' }],
    }
    const again = planProductRu(ukAfter, ruAfter, dict)
    expect(again.write).toBe(false)
    expect(again.changes).toEqual([])
  })

  it('a «вручну» group is never touched', () => {
    const p = planProductRu(
      { ...uk, ruAuto: { nameMode: 'manual', attrsMode: null } },
      ruProm,
      dict,
    )
    expect(p.changes.map((c) => c.field)).not.toContain('name')
    expect(p.ruAuto.to.nameMode).toBe('manual')
    expect(p.ruAuto.to.attrsMode).toBe('auto')
  })

  it('a stamp change (dictionary or uk) makes the group due even if ru already matches', () => {
    const done = planProductRu(uk, ruProm, dict)
    const ukAfter = { ...uk, ruAuto: { ...done.ruAuto.to, nameStamp: 'old' } }
    const ruAfter = {
      ...ruProm,
      name: 'Фара левая Ford',
      conditionText: 'Б/у',
      specs: [{ id: 's1', label: 'Цвет', value: 'черный' }],
    }
    const p = planProductRu(ukAfter, ruAfter, dict)
    expect(p.nameDue).toBe(true)
    expect(p.attrsDue).toBe(false)
    expect(p.changes).toEqual([])
    expect(p.ruAuto.to.nameStamp).toBe(nameStampOf(uk, dict))
  })

  it('stamps move with the published dictionary', () => {
    const d2 = compileDict([{ term: 'фара', replacement: 'фара', published: true }])
    expect(nameStampOf(uk, d2)).not.toBe(nameStampOf(uk, dict))
  })

  it('reports untranslated words', () => {
    const p = planProductRu({ ...uk, name: 'Фара ліва кронштейн' }, ruProm, dict)
    expect(p.missing).toEqual(['кронштейн'])
  })
})

describe('buildRuData', () => {
  it('sends every required localized field with uk row ids and keeps the slug', () => {
    const data = buildRuData(uk, ruProm, new Map([['name', 'Фара левая Ford']]), {
      nameMode: 'auto',
      nameStamp: 'x',
      attrsMode: null,
      attrsStamp: null,
    })
    expect(data).toEqual({
      slug: 'fara-liva',
      name: 'Фара левая Ford',
      conditionText: 'Вживаний',
      specs: [{ id: 's1', label: 'Колір', value: 'чорний' }],
      specValues: [{ id: 'v1', key: 'volume', label: 'Обʼєм', value: '2.5' }],
      ruAuto: { nameMode: 'auto', nameStamp: 'x', attrsMode: null, attrsStamp: null },
    })
  })
})

describe('ukHash', () => {
  it('ignores updatedAt and the ru marks only', () => {
    const a = { ...uk, updatedAt: '1' }
    expect(ukHash({ ...a, updatedAt: '2', ruAuto: { nameMode: 'auto' } })).toBe(ukHash(a))
    expect(ukHash({ ...a, name: 'x' })).not.toBe(ukHash(a))
    expect(ukHash({ ...a, slug: 'x' })).not.toBe(ukHash(a))
  })
})

describe('latinDigitTokens', () => {
  it('compares Latin and digit tokens regardless of case and order', () => {
    expect(latinDigitTokens('Фара Ford RANGER 2.5 06-12')).toBe(
      latinDigitTokens('Фара левая 06-12 ranger ford 2.5'),
    )
    expect(latinDigitTokens('Hilux 2.5')).not.toBe(latinDigitTokens('L200 2.5'))
  })
})
