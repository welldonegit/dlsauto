import { describe, expect, it } from 'vitest'

import { productTermIndex, type DictRowWithId } from './dictionary-auto'
import { FIX_1220, planConditionFix, planDictionaryRemoval } from './fix-condition-1220'

const bad = 'Перевіренний Насос топливный высокого давления (ПНВТ) Nissan Navara D40 2.5'

describe('planConditionFix (owner 20.12)', () => {
  it('only the six SKUs, only when the text starts with «Перевіренний»', () => {
    const products = [
      ...FIX_1220.skus.map((sku, i) => ({ id: i + 1, sku, conditionText: bad })),
      // the same typo on another product is not this fix
      { id: 99, sku: 'ND40-0001', conditionText: bad },
    ]
    const p = planConditionFix(products)
    expect(p.changes.map((c) => c.sku)).toEqual([...FIX_1220.skus])
    expect(p.changes.every((c) => c.from === bad && c.to === 'Перевірений')).toBe(true)
    expect(p.changes.map((c) => c.id)).not.toContain(99)
  })

  it('a text already fixed or edited by a person → a plan line, no change', () => {
    const p = planConditionFix([
      { id: 1, sku: 'REX01-0024', conditionText: 'Перевірений' },
      { id: 2, sku: 'L205-0088', conditionText: 'Вживаний, без зауважень' },
      { id: 3, sku: 'ND40-0129', conditionText: 'Перевіренний  Насос (два пробіли)' },
    ])
    expect(p.changes.map((c) => c.sku)).toEqual(['ND40-0129'])
    expect(p.skipped.map((s) => s.sku)).toEqual([
      'REX01-0024',
      'L205-0088',
      'GC99-0084',
      'HLX05-0044',
      'TRG02-0030',
    ])
    expect(p.skipped[0].reason).toContain('Перевіренний')
    expect(p.skipped[2].reason).toBe('товар не найден')
  })
})

describe('planDictionaryRemoval', () => {
  const row = (id: number, term: string, extra: Partial<DictRowWithId> = {}): DictRowWithId => ({
    id,
    term,
    replacement: null,
    published: false,
    ...extra,
  })
  const clean = [productTermIndex(['Насос паливний ПНВТ Nissan', 'Перевірений'])]

  it('removes the four rows when unpublished, untranslated and gone from uk', () => {
    const rows = FIX_1220.terms.map((t, i) => row(i + 1, t))
    const p = planDictionaryRemoval([...rows, row(9, 'насос')], clean)
    expect(p.remove.map((r) => r.term)).toEqual([...FIX_1220.terms])
    expect(p.skipped).toEqual([])
  })

  it('keeps a published row, a translated one and a word still in use', () => {
    const rows = [
      row(1, 'высокого', { published: true, replacement: 'высокого' }),
      row(2, 'давления', { replacement: 'давления' }),
      row(3, 'топливный'),
      row(4, 'перевіренний'),
    ]
    const used = [...clean, productTermIndex(['Фільтр', 'Насос топливный б/в'])]
    const p = planDictionaryRemoval(rows, used)
    expect(p.remove.map((r) => r.term)).toEqual(['перевіренний'])
    expect(p.skipped.map((s) => s.term)).toEqual(['высокого', 'давления', 'топливный'])
    expect(p.skipped[2].reason).toContain('1 товаров')
  })

  it('a row that is not there is a plan line', () => {
    const p = planDictionaryRemoval([], clean)
    expect(p.remove).toEqual([])
    expect(p.skipped.every((s) => s.reason === 'записи нет в словаре')).toBe(true)
  })
})
