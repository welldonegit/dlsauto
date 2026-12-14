import { describe, expect, it } from 'vitest'

import { isCheckKind, mayQueue } from './checks'

describe('KeyCRM tasks: who may start what (batch 26.4)', () => {
  it('«Звірити» / «Прив’язати знайдені» — admin only; the file — admin and manager', () => {
    expect(mayQueue('check', 'admin')).toBe(true)
    expect(mayQueue('link', 'admin')).toBe(true)
    expect(mayQueue('check', 'manager')).toBe(false)
    expect(mayQueue('link', 'manager')).toBe(false)
    expect(mayQueue('file', 'manager')).toBe(true)
    expect(mayQueue('file', 'admin')).toBe(true)
    expect(mayQueue('file', null)).toBe(false)
  })
  it('unknown kinds are refused', () => {
    expect(isCheckKind('check')).toBe(true)
    expect(isCheckKind('delete')).toBe(false)
    expect(isCheckKind(undefined)).toBe(false)
  })
})
