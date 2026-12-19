import { describe, expect, it } from 'vitest'

import { activeSeason, seasonEffect } from './season'

// December → Europe/Kyiv is EET (UTC+2).
const at = (iso: string) => new Date(iso)

describe('activeSeason', () => {
  it('off when no season is chosen', () => {
    expect(activeSeason(null, at('2026-12-20T12:00:00Z'))).toBeNull()
    expect(activeSeason({ current: 'none' }, at('2026-12-20T12:00:00Z'))).toBeNull()
    expect(
      activeSeason({ current: 'none', manualOverride: true }, at('2026-12-20T12:00:00Z')),
    ).toBeNull()
  })

  it('manual switch ignores the dates', () => {
    const cfg = {
      current: 'new_year' as const,
      manualOverride: true,
      dateFrom: '2027-01-01T12:00:00.000Z',
      dateTo: '2027-01-10T12:00:00.000Z',
    }
    expect(activeSeason(cfg, at('2026-12-10T12:00:00Z'))).toBe('new_year')
  })

  it('by dates, both ends inclusive (Kyiv calendar day)', () => {
    const cfg = {
      current: 'new_year' as const,
      dateFrom: '2026-12-15T12:00:00.000Z',
      dateTo: '2027-01-10T12:00:00.000Z',
    }
    expect(activeSeason(cfg, at('2026-12-14T21:00:00Z'))).toBeNull() // 23:00 Kyiv, 14th
    expect(activeSeason(cfg, at('2026-12-14T22:30:00Z'))).toBe('new_year') // 00:30 Kyiv, 15th
    expect(activeSeason(cfg, at('2027-01-10T21:00:00Z'))).toBe('new_year') // 23:00 Kyiv, 10th
    expect(activeSeason(cfg, at('2027-01-10T22:30:00Z'))).toBeNull() // 11th in Kyiv
  })

  it('an empty end is open; no dates → on', () => {
    expect(activeSeason({ current: 'easter' }, at('2026-04-01T12:00:00Z'))).toBe('easter')
    expect(
      activeSeason(
        { current: 'halloween', dateFrom: '2026-10-20T12:00:00.000Z' },
        at('2027-03-01T12:00:00Z'),
      ),
    ).toBe('halloween')
    expect(
      activeSeason(
        { current: 'halloween', dateTo: '2026-11-01T12:00:00.000Z' },
        at('2026-11-02T12:00:00Z'),
      ),
    ).toBeNull()
  })
})

describe('seasonEffect', () => {
  const on = { home: true, reducedMotion: false }

  it('by season: snow, bats, catkins; nothing without a season', () => {
    expect(seasonEffect('new_year', on)).toBe('snow')
    expect(seasonEffect('halloween', on)).toBe('bats')
    expect(seasonEffect('easter', on)).toBe('catkins')
    expect(seasonEffect(null, on)).toBeNull()
  })

  it('bats and catkins — the home page only; snow everywhere', () => {
    const other = { home: false, reducedMotion: false }
    expect(seasonEffect('easter', other)).toBeNull()
    expect(seasonEffect('halloween', other)).toBeNull()
    expect(seasonEffect('new_year', other)).toBe('snow')
  })

  it('nothing under prefers-reduced-motion', () => {
    for (const s of ['new_year', 'halloween', 'easter'] as const) {
      expect(seasonEffect(s, { home: true, reducedMotion: true })).toBeNull()
      expect(seasonEffect(s, { home: false, reducedMotion: true })).toBeNull()
    }
  })
})
