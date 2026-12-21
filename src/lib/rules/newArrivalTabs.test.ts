import { describe, expect, it } from 'vitest'

import { newArrivalTabs } from './newArrivalTabs'

describe('newArrivalTabs («Нові надходження», owner 07.12)', () => {
  it('«Усі» plus each category that has a card, in first-seen order', () => {
    const cards = [{ cat: 'Оптика' }, { cat: 'Двигуни' }, { cat: 'Оптика' }, { cat: 'Кузов' }]
    expect(newArrivalTabs(cards, 'Усі').map((t) => t.key)).toEqual([
      'all',
      'Оптика',
      'Двигуни',
      'Кузов',
    ])
  })

  it('every category tab has at least one card', () => {
    const cards = [{ cat: 'Оптика' }, { cat: '' }, { cat: null }, { cat: 'Двигуни' }]
    const tabs = newArrivalTabs(cards, 'Усі')
    for (const t of tabs.filter((x) => x.key !== 'all')) {
      expect(cards.some((c) => c.cat === t.key)).toBe(true)
    }
    expect(tabs.map((t) => t.key)).toEqual(['all', 'Оптика', 'Двигуни'])
  })

  it('cards without a category still keep «Усі»', () => {
    expect(newArrivalTabs([{ cat: null }], 'Усі')).toEqual([{ key: 'all', label: 'Усі' }])
  })

  it('no cards → no tabs (the block is not rendered)', () => {
    expect(newArrivalTabs([], 'Усі')).toEqual([])
  })
})
