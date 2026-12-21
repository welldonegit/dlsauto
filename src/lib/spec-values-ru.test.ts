import { describe, expect, it } from 'vitest'

import { displaySpecRows } from './productCard'
import { buildSpecValueTable, localizeSpecValues } from './spec-values-ru'

const uk = [
  {
    id: 7,
    specTemplate: [
      {
        id: 'f1',
        key: 'fuel',
        name: 'Паливо',
        type: 'select' as const,
        options: [
          { id: 'o1', value: 'Бензин' },
          { id: 'o2', value: 'дизель' },
        ],
      },
      {
        id: 'f2',
        key: 'color',
        name: 'Колір',
        type: 'select' as const,
        options: [
          { id: 'c1', value: 'Чорний' },
          { id: 'c2', value: 'Синя' },
        ],
      },
      { id: 'f3', key: 'code', name: 'Код', type: 'text' as const },
    ],
  },
]
const ru = [
  {
    id: 7,
    specTemplate: [
      {
        id: 'f1',
        key: 'fuel',
        name: 'Топливо',
        type: 'select' as const,
        options: [
          { id: 'o1', value: 'Бензин' },
          { id: 'o2', value: 'дизель' },
        ],
      },
      {
        id: 'f2',
        key: 'color',
        name: 'Цвет',
        type: 'select' as const,
        options: [
          { id: 'c1', value: 'Черный' },
          { id: 'c2', value: 'Синяя' },
        ],
      },
      { id: 'f3', key: 'code', name: 'Код', type: 'text' as const },
    ],
  },
]
const table = buildSpecValueTable(uk, ru)

describe('ru values of category characteristics (STAGE_RU_4)', () => {
  it('select value equal to a uk option shows the ru option of the same row', () => {
    const rows = localizeSpecValues(
      {
        category: 7,
        specValues: [
          { key: 'color', label: 'Цвет', value: 'чорний' },
          { key: 'code', label: 'Код', value: 'Чорний' },
          { key: 'fuel', label: 'Топливо', value: 'дизель' },
        ],
      },
      table,
    )
    expect(rows?.map((r) => r.value)).toEqual(['Черный', 'Чорний', 'дизель'])
  })

  it('multi-choice «|» values map part by part, unknown parts stay', () => {
    const rows = localizeSpecValues(
      {
        category: { id: 7 } as never,
        specValues: [{ key: 'color', label: 'Цвет', value: 'Синя|Біла' }],
      },
      table,
    )
    expect(rows?.[0].value).toBe('Синяя|Біла')
  })

  it('no table (uk), other category or no match → the same array, data untouched', () => {
    const specValues = [{ key: 'color', label: 'Колір', value: 'Чорний' }]
    expect(localizeSpecValues({ category: 7, specValues }, undefined)).toBe(specValues)
    expect(localizeSpecValues({ category: 8, specValues }, table)).toBe(specValues)
    const other = [{ key: 'color', label: 'Цвет', value: 'Зелений' }]
    expect(localizeSpecValues({ category: 7, specValues: other }, table)).toBe(other)
    expect(specValues[0].value).toBe('Чорний')
  })

  it('options without a ru label or with ru equal to uk are not in the table', () => {
    expect(table.get(7)?.has('fuel')).toBe(false)
    expect(table.get(7)?.get('color')?.size).toBe(2)
  })

  it('displaySpecRows: uk unchanged, ru with ru option labels', () => {
    const p = {
      category: 7,
      specValues: [{ key: 'color', label: 'Колір', value: 'Чорний' }],
      specs: [],
    }
    expect(displaySpecRows(p)).toEqual([{ k: 'Колір', v: 'Чорний' }])
    expect(displaySpecRows(p, table)).toEqual([{ k: 'Колір', v: 'Черный' }])
  })
})
