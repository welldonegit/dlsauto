import { describe, expect, it } from 'vitest'

import { COMBO_INDEX_MIN, comboState } from './combo'

describe('comboState (Stage 8c, threshold = COMBO_INDEX_MIN)', () => {
  it('0 products → temporary redirect to the model page', () => {
    expect(comboState(0)).toBe('redirect')
    expect(comboState(-1)).toBe('redirect')
  })

  it('1..threshold-1 → opens but noindex, not in sitemap', () => {
    expect(comboState(1)).toBe('noindex')
    expect(comboState(COMBO_INDEX_MIN - 1)).toBe('noindex')
  })

  it('≥ threshold → indexed, self-canonical, in sitemap', () => {
    expect(comboState(COMBO_INDEX_MIN)).toBe('index')
    expect(comboState(COMBO_INDEX_MIN + 50)).toBe('index')
  })

  it('threshold is 3 (matches the 8c analysis decision)', () => {
    expect(COMBO_INDEX_MIN).toBe(3)
  })
})
