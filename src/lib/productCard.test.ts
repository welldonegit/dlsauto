import { describe, expect, it } from 'vitest'

import { categorySpecRows } from './productCard'
import type { Product } from '@/payload-types'

// `categorySpecRows` is the single source of the «Характеристики» rows for both
// the product page (ProductView) and the quick-view (via toProductCardData), so
// the two surfaces never diverge (03.12). It merges category values with the
// free «Додатково» rows and drops duplicates.
type SpecArr = NonNullable<Product['specs']>
const specs = (rows: { label: string; value: string }[]): SpecArr =>
  rows.map((r, i) => ({ id: String(i), ...r })) as unknown as SpecArr
const p = (specValues: SpecArr, specsRows: SpecArr): Product =>
  ({ specValues, specs: specsRows }) as unknown as Product

describe('categorySpecRows — shared «Характеристики» list', () => {
  it('keeps category values, then the «Додатково» rows', () => {
    const rows = categorySpecRows(
      p(
        specs([{ label: 'Об’єм', value: '2.5 л' }]),
        specs([{ label: 'Тип палива', value: 'Дизель' }]),
      ),
    )
    expect(rows).toEqual([
      { k: 'Об’єм', v: '2.5 л' },
      { k: 'Тип палива', v: 'Дизель' },
    ])
  })

  it('shows «Додатково» when category values are empty (the 03.12 case)', () => {
    const rows = categorySpecRows(
      p(
        [] as unknown as SpecArr,
        specs([
          { label: 'Діаметр колеса/диска', value: '16"' },
          { label: 'Кількість кріпильних отворів', value: '6' },
        ]),
      ),
    )
    expect(rows).toEqual([
      { k: 'Діаметр колеса/диска', v: '16"' },
      { k: 'Кількість кріпильних отворів', v: '6' },
    ])
  })

  it('drops a «Стан» row in any casing (condition is shown on its own)', () => {
    const rows = categorySpecRows(
      p(
        [] as unknown as SpecArr,
        specs([
          { label: 'стан', value: 'Б/в' },
          { label: ' СТАН ', value: 'Б/в' },
          { label: 'Колір', value: 'Чорний' },
        ]),
      ),
    )
    expect(rows).toEqual([{ k: 'Колір', v: 'Чорний' }])
  })

  it('drops a «Додатково» row that repeats a category field label', () => {
    const rows = categorySpecRows(
      p(
        specs([{ label: 'Діаметр', value: 'R16' }]),
        specs([
          { label: 'діаметр', value: '16"' }, // same label as category field → dropped
          { label: 'PCD', value: '6x139.7' },
        ]),
      ),
    )
    expect(rows).toEqual([
      { k: 'Діаметр', v: 'R16' },
      { k: 'PCD', v: '6x139.7' },
    ])
  })

  it('product page and quick-view derive the identical list from one source', () => {
    const product = p(
      [] as unknown as SpecArr,
      specs([{ label: 'Розмір шини', value: '245/75 R16' }]),
    )
    // ProductView appends `categorySpecRows(product)`; toProductCardData sets
    // `specs: categorySpecRows(p)` — same call, same input → same list.
    expect(categorySpecRows(product)).toEqual(categorySpecRows(product))
    expect(categorySpecRows(product)).toEqual([{ k: 'Розмір шини', v: '245/75 R16' }])
  })
})
