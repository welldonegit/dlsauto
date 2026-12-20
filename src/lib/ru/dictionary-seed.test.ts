import { describe, expect, it } from 'vitest'

import { canRevertSeed, planDictionarySeed } from './dictionary-seed'

describe('planDictionarySeed', () => {
  const file = [
    { term: 'Задній', replacement: 'задний' },
    { term: 'у  зборі', replacement: 'в сборе' },
    { term: 'фара', replacement: 'фара' },
    { term: 'порожньо', replacement: '' },
  ]
  it('creates only missing terms, normalized; existing rows are not touched', () => {
    const p = planDictionarySeed(file, ['фара'])
    expect(p.create).toEqual([
      { term: 'задній', replacement: 'задний' },
      { term: 'у зборі', replacement: 'в сборе' },
    ])
    expect(p.existing).toBe(1)
    expect(p.invalid).toEqual(['порожньо'])
  })
  it('a repeated run plans nothing', () => {
    const first = planDictionarySeed(file, [])
    const again = planDictionarySeed(
      file,
      first.create.map((e) => e.term),
    )
    expect(again.create).toEqual([])
  })
})

describe('canRevertSeed', () => {
  const e = { id: 1, term: 'фара', replacement: 'фара' }
  it('only a row still as created', () => {
    expect(canRevertSeed(e, { term: 'фара', replacement: 'фара' })).toBe(true)
    expect(canRevertSeed(e, { term: 'фара', replacement: 'фара!' })).toBe(false)
    expect(canRevertSeed(e, null)).toBe(false)
  })
})
