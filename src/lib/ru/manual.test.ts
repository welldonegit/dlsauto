import { describe, expect, it } from 'vitest'

import { detectManualRu, isRuEdit } from './manual'

const stored = {
  name: { uk: 'Фара ліва', ru: 'Фара левая' },
  conditionText: { uk: 'Вживаний', ru: 'Б/у' },
  specs: [{ id: 'a1', label: { uk: 'Колір', ru: 'Цвет' }, value: { uk: 'чорний', ru: 'черный' } }],
}

describe('isRuEdit', () => {
  it('empty input is not an edit', () => {
    expect(isRuEdit('', { uk: 'x', ru: 'y' })).toBe(false)
    expect(isRuEdit(undefined, { uk: 'x', ru: 'y' })).toBe(false)
  })
  it('same as stored ru is not an edit', () => {
    expect(isRuEdit('y', { uk: 'x', ru: 'y' })).toBe(false)
  })
  it('stored ru empty and the uk fallback saved back is not an edit', () => {
    expect(isRuEdit('x', { uk: 'x', ru: null })).toBe(false)
    expect(isRuEdit('x', { uk: 'x' })).toBe(false)
  })
  it('a different value is an edit', () => {
    expect(isRuEdit('z', { uk: 'x', ru: 'y' })).toBe(true)
    expect(isRuEdit('z', { uk: 'x', ru: null })).toBe(true)
  })
})

describe('detectManualRu', () => {
  it('saving the ru card unchanged marks nothing', () => {
    const data = {
      name: 'Фара левая',
      conditionText: 'Б/у',
      specs: [{ id: 'a1', label: 'Цвет', value: 'черный' }],
    }
    expect(detectManualRu(data, stored)).toEqual({ name: false, attrs: false })
  })

  it('saving in ru while the ru name is empty (form showed uk) marks nothing', () => {
    const empty = {
      name: { uk: 'Фара ліва', ru: null },
      conditionText: { uk: 'Вживаний', ru: null },
      specs: [{ id: 'a1', label: { uk: 'Колір', ru: null }, value: { uk: 'чорний', ru: null } }],
    }
    const data = {
      name: 'Фара ліва',
      conditionText: 'Вживаний',
      specs: [{ id: 'a1', label: 'Колір', value: 'чорний' }],
    }
    expect(detectManualRu(data, empty)).toEqual({ name: false, attrs: false })
  })

  it('editing the ru name marks the name only', () => {
    const data = {
      name: 'Фара левая (новая)',
      conditionText: 'Б/у',
      specs: [{ id: 'a1', label: 'Цвет', value: 'черный' }],
    }
    expect(detectManualRu(data, stored)).toEqual({ name: true, attrs: false })
  })

  it('editing conditionText or a spec marks attrs only', () => {
    expect(detectManualRu({ name: 'Фара левая', conditionText: 'Как новая' }, stored)).toEqual({
      name: false,
      attrs: true,
    })
    expect(
      detectManualRu({ specs: [{ id: 'a1', label: 'Цвет', value: 'синий' }] }, stored),
    ).toEqual({ name: false, attrs: true })
  })

  it('a new spec row with a ru value is an edit', () => {
    expect(
      detectManualRu({ specs: [{ id: 'new', label: 'Материал', value: 'пластик' }] }, stored),
    ).toEqual({ name: false, attrs: true })
  })

  it('fields absent from the write are not compared', () => {
    expect(detectManualRu({}, stored)).toEqual({ name: false, attrs: false })
  })
})
