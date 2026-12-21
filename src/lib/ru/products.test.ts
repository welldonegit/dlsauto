import { describe, expect, it } from 'vitest'

import {
  attrsStampOf,
  buildRuData,
  latinDigitTokens,
  nameStampOf,
  planProductRu,
  planSpecLabels,
  ruValuesOf,
  specLabelsOf,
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

  it('a moved stamp with ru already matching is marks only, no ru write (STAGE_RU_4)', () => {
    const done = planProductRu(uk, ruProm, dict)
    const ukAfter = { ...uk, ruAuto: { ...done.ruAuto.to, nameStamp: 'old' } }
    const ruAfter = {
      ...ruProm,
      name: 'Фара левая Ford',
      conditionText: 'Б/у',
      specs: [{ id: 's1', label: 'Цвет', value: 'черный' }],
    }
    const p = planProductRu(ukAfter, ruAfter, dict)
    expect(p.nameDue).toBe(false)
    expect(p.attrsDue).toBe(false)
    expect(p.changes).toEqual([])
    expect(p.write).toBe(false)
    expect(p.marksOnly).toBe(true)
    expect(p.ruAuto.to.nameStamp).toBe(nameStampOf(uk, dict))
  })

  it('stamps move only with the pairs the text used', () => {
    const unused = compileDict([
      ...[...dict.map].map(([term, replacement]) => ({ term, replacement, published: true })),
      { term: 'двері', replacement: 'дверь', published: true },
    ])
    expect(nameStampOf(uk, unused)).toBe(nameStampOf(uk, dict))
    const changed = compileDict(
      [...dict.map].map(([term, replacement]) => ({
        term,
        replacement: term === 'ліва' ? 'левый' : replacement,
        published: true,
      })),
    )
    expect(nameStampOf(uk, changed)).not.toBe(nameStampOf(uk, dict))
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

describe('ru labels of «Характеристики категорії» (STAGE_RU_2)', () => {
  const labels = new Map([['volume', 'Объем']])
  const ruCopy: ProductLocaleDoc = {
    ...ruProm,
    specValues: [{ id: 'v1', key: 'volume', label: 'Обʼєм', value: '2.5' }],
  }

  it('label = ru name of the key in the template; value untouched', () => {
    expect(planSpecLabels(uk, ruCopy, labels)).toEqual([
      { field: 'specValues.v1.label', from: 'Обʼєм', to: 'Объем' },
    ])
    const data = buildRuData(uk, ruCopy, new Map([['specValues.v1.label', 'Объем']]), {
      nameMode: null,
      nameStamp: null,
      attrsMode: null,
      attrsStamp: null,
    })
    expect(data.specValues).toEqual([{ id: 'v1', key: 'volume', label: 'Объем', value: '2.5' }])
  })

  it('a key with no ru name keeps its label; no template — nothing planned', () => {
    expect(planSpecLabels(uk, ruCopy, new Map([['fuel', 'Топливо']]))).toEqual([])
    expect(planSpecLabels(uk, ruCopy, undefined)).toEqual([])
  })

  it('ru-auto: the attrs group picks the label up; done → not planned again', () => {
    const p = planProductRu(uk, ruCopy, dict, labels)
    expect(p.changes).toContainEqual({ field: 'specValues.v1.label', from: 'Обʼєм', to: 'Объем' })
    const to = (f: string) => p.changes.find((c) => c.field === f)?.to
    const after: ProductLocaleDoc = {
      ...ruCopy,
      name: to('name'),
      conditionText: to('conditionText'),
      specs: [{ id: 's1', label: to('specs.s1.label'), value: to('specs.s1.value') }],
      specValues: [{ id: 'v1', key: 'volume', label: 'Объем', value: '2.5' }],
    }
    const again = planProductRu({ ...uk, ruAuto: p.ruAuto.to }, after, dict, labels)
    expect(again.changes).toEqual([])
    expect(again.write).toBe(false)
  })

  it('a «вручну» condition+specs group is never planned', () => {
    const manual = { ...uk, ruAuto: { attrsMode: 'manual' as const } }
    const p = planProductRu(manual, ruCopy, dict, labels)
    expect(p.changes.map((c) => c.field)).not.toContain('specValues.v1.label')
  })

  it('labels by the product category; revert reads the label back', () => {
    const index = new Map([[3, labels]])
    expect(specLabelsOf(index, { ...uk, category: 3 })).toBe(labels)
    expect(specLabelsOf(index, { ...uk, category: 4 })).toBeUndefined()
    expect(ruValuesOf(ruCopy).get('specValues.v1.label')).toBe('Обʼєм')
  })
})

describe('ru-auto writes only real ru changes (STAGE_RU_4, owner 21.12)', () => {
  const rows = (over: Record<string, string> = {}, extra: [string, string][] = []) =>
    compileDict(
      [
        ['фара', 'фара'],
        ['ліва', 'левая'],
        ['права', 'правая'],
        ['вживаний', 'б/у'],
        ['колір', 'цвет'],
        ['чорний', 'черный'],
        ['двері', 'дверь'],
        ...extra,
      ].map(([term, replacement]) => ({
        term,
        replacement: over[term] ?? replacement,
        published: true,
      })),
    )
  const d1 = rows()
  const left: ProductLocaleDoc = { ...uk, id: 1, name: 'Фара ліва Ford' }
  const right: ProductLocaleDoc = { ...uk, id: 2, sku: 'FR-2', name: 'Фара права Ford' }

  /** The product after a full ru-auto run with `d`: ru = translation, marks set. */
  function synced(u: ProductLocaleDoc, d: ReturnType<typeof compileDict>) {
    const p = planProductRu(u, { id: u.id, specs: u.specs, specValues: u.specValues }, d)
    const to = (f: string) => p.changes.find((c) => c.field === f)?.to
    const ru: ProductLocaleDoc = {
      id: u.id,
      name: to('name'),
      conditionText: to('conditionText'),
      specs: (u.specs ?? []).map((r) => ({
        id: r.id,
        label: to(`specs.${r.id}.label`),
        value: to(`specs.${r.id}.value`),
      })),
      specValues: u.specValues,
    }
    return { uk: { ...u, ruAuto: p.ruAuto.to }, ru }
  }
  const run = (products: ReturnType<typeof synced>[], d: ReturnType<typeof compileDict>) =>
    products.map((s) => planProductRu(s.uk, s.ru, d))

  it('an edit of a word no product has — 0 writes, 0 marks', () => {
    const state = [synced(left, d1), synced(right, d1)]
    const plans = run(state, rows({ двері: 'двери' }))
    expect(plans.filter((p) => p.write)).toHaveLength(0)
    expect(plans.filter((p) => p.marksOnly)).toHaveLength(0)
  })

  it('an edit of a word some products have — a write only for those', () => {
    const state = [synced(left, d1), synced(right, d1)]
    const plans = run(state, rows({ ліва: 'левый' }))
    expect(plans.filter((p) => p.write).map((p) => p.id)).toEqual([1])
    expect(plans[0].changes).toEqual([
      { field: 'name', from: 'Фара левая Ford', to: 'Фара левый Ford' },
    ])
    expect(plans[1].write).toBe(false)
    expect(plans[1].marksOnly).toBe(false)
  })

  it('an edit of the uk name — a write', () => {
    const s = synced(left, d1)
    const p = planProductRu({ ...s.uk, name: 'Фара права Ford' }, s.ru, d1)
    expect(p.write).toBe(true)
    expect(p.changes).toEqual([{ field: 'name', from: 'Фара левая Ford', to: 'Фара правая Ford' }])
  })

  it('a «вручну» group is not touched by a word edit', () => {
    const s = synced(left, d1)
    const manual = { ...s.uk, ruAuto: { ...s.uk.ruAuto, nameMode: 'manual' as const } }
    const ru = { ...s.ru, name: 'Фара левая (руками)' }
    const p = planProductRu(manual, ru, rows({ ліва: 'левый' }))
    expect(p.write).toBe(false)
    expect(p.marksOnly).toBe(false)
    expect(p.ruAuto.to.nameMode).toBe('manual')
    expect(p.ruAuto.to.nameStamp).toBe(s.uk.ruAuto?.nameStamp)
  })

  it('a word published later reaches the product where it was «не перекладено»', () => {
    const withBracket: ProductLocaleDoc = { ...left, name: 'Фара ліва кронштейн Ford' }
    const s = synced(withBracket, d1)
    expect(s.ru.name).toBe('Фара левая кронштейн Ford')
    expect(planProductRu(s.uk, s.ru, d1).missing).toEqual(['кронштейн'])
    const d2 = rows({}, [['кронштейн', 'кронштейн-ру']])
    const p = planProductRu(s.uk, s.ru, d2)
    expect(p.write).toBe(true)
    expect(p.changes).toEqual([
      { field: 'name', from: 'Фара левая кронштейн Ford', to: 'Фара левая кронштейн-ру Ford' },
    ])
  })

  it('a new stamp formula over matching ru — marks only for every product, no ru write', () => {
    const state = [synced(left, d1), synced(right, d1)].map((s) => ({
      ...s,
      uk: { ...s.uk, ruAuto: { ...s.uk.ruAuto, nameStamp: 'v1', attrsStamp: 'v1' } },
    }))
    const plans = run(state, d1)
    expect(plans.every((p) => !p.write && p.marksOnly)).toBe(true)
    // …and after the marks are stored, the next run does nothing.
    const after = state.map((s, i) => ({ ...s, uk: { ...s.uk, ruAuto: plans[i].ruAuto.to } }))
    expect(run(after, d1).every((p) => !p.write && !p.marksOnly)).toBe(true)
  })

  it('a never-marked product whose ru already matches — marks only', () => {
    const s = synced(left, d1)
    const p = planProductRu({ ...s.uk, ruAuto: null }, s.ru, d1)
    expect(p.write).toBe(false)
    expect(p.marksOnly).toBe(true)
    expect(p.ruAuto.to.nameMode).toBe('auto')
  })
})
