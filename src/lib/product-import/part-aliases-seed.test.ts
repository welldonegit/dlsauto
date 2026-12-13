import { describe, expect, it } from 'vitest'

import { PART_TYPES } from '../../../scripts/seed/catalog-reference'
import { PART_TYPE_ALIASES } from '../../../scripts/seed/part-aliases'
import { planPartAliases } from './part-aliases-seed'

describe('seed:part-aliases plan (owner 13.12)', () => {
  it('fills only types with empty synonyms; a repeated run changes nothing', () => {
    const types = [
      { id: 1, name: 'Двигун у зборі', aliases: [] },
      { id: 2, name: 'Супорт', aliases: ['мій синонім'] },
    ]
    const plan = planPartAliases(types, {
      'Двигун у зборі': ['мотор', 'мотор'],
      Супорт: ['суппорт'],
      Нема: ['x'],
    })
    expect(plan.fill).toEqual([{ id: 1, name: 'Двигун у зборі', aliases: ['мотор'] }])
    expect(plan.kept).toEqual(['Супорт'])
    expect(plan.unknown).toEqual(['Нема'])
    const after = types.map((t) => (t.id === 1 ? { ...t, aliases: ['мотор'] } : t))
    expect(planPartAliases(after, { 'Двигун у зборі': ['мотор'] }).fill).toEqual([])
  })

  it('every name of the source is a type of the reference', () => {
    const names = new Set(PART_TYPES.map((t) => t.name))
    expect(Object.keys(PART_TYPE_ALIASES).filter((n) => !names.has(n))).toEqual([])
  })
})
