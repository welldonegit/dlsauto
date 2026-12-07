import { describe, expect, it } from 'vitest'

import { conditionOptions, facetOptions } from './conditionFacet'

const ALL = [
  { value: 'used_checked' },
  { value: 'used' },
  { value: 'used_defects' },
  { value: 'new' },
]
const vals = (o: { value: string }[]) => o.map((x) => x.value)

describe('conditionOptions («Стан» group)', () => {
  it('lists only values with products, in the fixed order', () => {
    expect(vals(conditionOptions(ALL, ['new', 'used'], []))).toEqual(['used', 'new'])
  })
  it('hides the group when fewer than two values have products', () => {
    expect(conditionOptions(ALL, ['used'], [])).toEqual([])
    expect(conditionOptions(ALL, [], [])).toEqual([])
  })
  it('keeps an active value visible even without products', () => {
    expect(vals(conditionOptions(ALL, ['used'], ['new']))).toEqual(['used', 'new'])
    expect(vals(conditionOptions(ALL, [], ['used_defects']))).toEqual(['used_defects'])
    expect(vals(conditionOptions(ALL, ['used', 'new'], ['used_defects']))).toEqual([
      'used',
      'used_defects',
      'new',
    ])
  })
  it('ignores unknown active values (no option to show)', () => {
    expect(conditionOptions(ALL, ['used'], ['bogus'])).toEqual([])
  })
})

describe('facetOptions («Гарантія», «Сторона» — walk batch 7)', () => {
  const WARR = [{ value: '14' }, { value: '30' }, { value: '60' }]
  const SIDE = [{ value: 'left' }, { value: 'right' }]
  it('lists only values with products, in the fixed order', () => {
    expect(vals(facetOptions(WARR, ['60', '14'], []))).toEqual(['14', '60'])
    expect(vals(facetOptions(SIDE, ['right', 'left'], []))).toEqual(['left', 'right'])
  })
  it('hides the group when fewer than two values have products', () => {
    expect(facetOptions(WARR, ['30'], [])).toEqual([])
    expect(facetOptions(SIDE, ['left'], [])).toEqual([])
    expect(facetOptions(SIDE, [], [])).toEqual([])
  })
  it('keeps an active value visible and removable', () => {
    expect(vals(facetOptions(WARR, ['30'], ['60']))).toEqual(['30', '60'])
    expect(vals(facetOptions(SIDE, [], ['right']))).toEqual(['right'])
    expect(vals(facetOptions(SIDE, ['left'], ['left']))).toEqual(['left'])
  })
})
