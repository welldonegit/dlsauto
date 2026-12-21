import { describe, expect, it } from 'vitest'

import { partTypeNameValidate } from './part-type-name'

describe('partTypeNameValidate (STAGE_RU_3)', () => {
  it('uk: an empty name is an error', () => {
    expect(partTypeNameValidate('', { req: { locale: 'uk' } })).toBeTypeOf('string')
    expect(partTypeNameValidate('   ', { req: { locale: 'uk' } })).toBeTypeOf('string')
    expect(partTypeNameValidate(null, { req: { locale: 'uk' } })).toBeTypeOf('string')
  })
  it('uk: a name passes', () => {
    expect(partTypeNameValidate('Фара', { req: { locale: 'uk' } })).toBe(true)
  })
  it('no locale on the request = default uk', () => {
    expect(partTypeNameValidate('', { req: {} })).toBeTypeOf('string')
  })
  it('ru: empty is allowed (fallback to uk)', () => {
    expect(partTypeNameValidate('', { req: { locale: 'ru' } })).toBe(true)
    expect(partTypeNameValidate(null, { req: { locale: 'ru' } })).toBe(true)
    expect(partTypeNameValidate('Фара', { req: { locale: 'ru' } })).toBe(true)
  })
})
