import { describe, expect, it } from 'vitest'

import { PROM_IMPORT_CONTEXT } from '@/integrations/prom/context'

import {
  compareNewArrivals,
  isNew,
  receivedAtOnCreate,
  SKIP_RECEIVED_AT,
  type NewArrivalRow,
} from './isNew'

const now = new Date('2026-02-01T12:00:00Z')

describe('isNew (receivedAt < 30 days or pinned, pin only when available)', () => {
  it('true within 30 days of receivedAt', () => {
    expect(isNew({ receivedAt: new Date('2026-01-20T00:00:00Z') }, now)).toBe(true)
  })
  it('false past 30 days', () => {
    expect(isNew({ receivedAt: new Date('2025-12-01T00:00:00Z') }, now)).toBe(false)
  })
  it('false without receivedAt (Prom import) — createdAt is not looked at', () => {
    const row = { receivedAt: null, createdAt: '2026-01-31T00:00:00Z' }
    expect(isNew(row, now)).toBe(false)
  })
  it('pinned overrides age', () => {
    expect(isNew({ receivedAt: '2024-01-01T00:00:00Z', pinnedNew: true }, now)).toBe(true)
    expect(isNew({ pinnedNew: true }, now)).toBe(true)
  })
  it('pin does not work for an unavailable product', () => {
    expect(isNew({ pinnedNew: true }, now, false)).toBe(false)
  })
  it('unavailable is never new, even when fresh', () => {
    expect(isNew({ receivedAt: '2026-01-31T00:00:00Z' }, now, false)).toBe(false)
  })
  it('accepts ISO strings', () => {
    expect(isNew({ receivedAt: '2026-01-28T00:00:00Z' }, now)).toBe(true)
  })
})

describe('compareNewArrivals (pinned → receivedAt desc → createdAt desc)', () => {
  const rows: (NewArrivalRow & { id: string })[] = [
    { id: 'old-created', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'recv-old', receivedAt: '2025-10-01T00:00:00Z', createdAt: '2025-10-01T00:00:00Z' },
    { id: 'new-created', createdAt: '2026-01-30T00:00:00Z' },
    { id: 'pinned', pinnedNew: true, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'recv-new', receivedAt: '2026-01-29T00:00:00Z', createdAt: '2025-06-01T00:00:00Z' },
  ]
  it('orders the tiers', () => {
    expect(
      rows
        .slice()
        .sort(compareNewArrivals)
        .map((r) => r.id),
    ).toEqual(['pinned', 'recv-new', 'recv-old', 'new-created', 'old-created'])
  })
  it('with no receivedAt anywhere = newest createdAt first (imported base)', () => {
    const imported = rows.filter((r) => !r.receivedAt && !r.pinnedNew)
    expect(imported.sort(compareNewArrivals).map((r) => r.id)).toEqual([
      'new-created',
      'old-created',
    ])
  })
})

describe('receivedAtOnCreate', () => {
  const base = { now, receivedAt: null }
  it('stamps today on create (admin / client table)', () => {
    expect(receivedAtOnCreate({ ...base, operation: 'create' })).toBe(now.toISOString())
  })
  it('keeps an explicit value', () => {
    expect(
      receivedAtOnCreate({ ...base, operation: 'create', receivedAt: '2026-01-01T00:00:00Z' }),
    ).toBeUndefined()
  })
  it('never on update', () => {
    expect(receivedAtOnCreate({ ...base, operation: 'update' })).toBeUndefined()
  })
  it('import:prom leaves receivedAt empty', () => {
    expect(PROM_IMPORT_CONTEXT[SKIP_RECEIVED_AT]).toBe(true)
    expect(
      receivedAtOnCreate({ ...base, operation: 'create', context: { ...PROM_IMPORT_CONTEXT } }),
    ).toBeUndefined()
  })
})
