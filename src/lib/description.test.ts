import { describe, expect, it } from 'vitest'

import { condTextToShow, showManualDescription } from './description'

describe('condTextToShow', () => {
  it('hides empty / whitespace text', () => {
    expect(condTextToShow('')).toBeNull()
    expect(condTextToShow(null)).toBeNull()
    expect(condTextToShow('   ')).toBeNull()
  })

  it('hides a bare «б/в»-style label regardless of case/spacing', () => {
    expect(condTextToShow('Б/в')).toBeNull()
    expect(condTextToShow('б/у')).toBeNull()
    expect(condTextToShow(' Вживаний ')).toBeNull()
  })

  it('hides text equal to the «Стан» value', () => {
    expect(condTextToShow('Б/в, перевірений', 'Б/в, перевірений')).toBeNull()
    expect(condTextToShow('новий', 'Новий')).toBeNull()
  })

  it('hides «Без зауважень» / «Без замечаний» regardless of case, spacing, trailing dot', () => {
    expect(condTextToShow('Без зауважень')).toBeNull()
    expect(condTextToShow('Без зауважень', 'Б/в')).toBeNull()
    expect(condTextToShow('  без  ЗАУВАЖЕНЬ. ')).toBeNull()
    expect(condTextToShow('Без замечаний')).toBeNull()
    expect(condTextToShow('без замечаний.')).toBeNull()
    expect(condTextToShow('Б/в.')).toBeNull()
  })

  it('shows any other text', () => {
    expect(condTextToShow('Без зауважень, є подряпина')).toBe('Без зауважень, є подряпина')
    expect(condTextToShow('Невелика подряпина', 'Б/в, з дефектами')).toBe('Невелика подряпина')
  })
})

describe('showManualDescription', () => {
  it('shows only when the flag is on AND there is content', () => {
    expect(showManualDescription(true, true)).toBe(true)
    expect(showManualDescription(undefined, true)).toBe(true) // default on
    expect(showManualDescription(null, true)).toBe(true)
    expect(showManualDescription(false, true)).toBe(false) // Prom import / opted out
    expect(showManualDescription(true, false)).toBe(false) // nothing to show
  })
})
