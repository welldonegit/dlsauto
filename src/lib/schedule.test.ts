import { describe, expect, it } from 'vitest'

import { formatScheduleLabel, formatScheduleLines, pickupOpenStatus, toSchedule } from './schedule'

const client = [
  { days: ['1', '2', '3', '4', '5'], opens: '9:00', closes: '18:00' },
  { days: ['6'], opens: '9:00', closes: '15:00' },
]

describe('pickup-points schedule rows → site text (owner 16.12)', () => {
  it('one line where there is room for one, a line per group elsewhere', () => {
    const plain = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '')
    expect(plain(formatScheduleLabel(client))).toBe('Пн–Пт 9–18, Сб 9–15')
    expect(formatScheduleLines(client).map(plain)).toEqual(['Пн–Пт 9–18', 'Сб 9–15'])
  })

  it('no rows → «графік уточнюється» and no status', () => {
    for (const s of [[], null, undefined]) {
      expect(formatScheduleLabel(s)).toBe('графік уточнюється')
      expect(formatScheduleLines(s)).toEqual(['графік уточнюється'])
      expect(pickupOpenStatus(s, new Date('2026-01-05T12:00:00Z'))).toBeNull()
    }
  })

  it('skips a broken row instead of failing', () => {
    expect(toSchedule([{ days: ['1'], opens: '18:00', closes: '9:00' }, ...client])).toHaveLength(2)
    expect(toSchedule([{ days: [], opens: '9:00', closes: '18:00' }])).toBeNull()
  })

  it('status follows the rows (Saturday closes at 15:00)', () => {
    expect(pickupOpenStatus(client, new Date('2026-01-10T13:30:00Z'))?.open).toBe(false) // 15:30 Sat
    expect(pickupOpenStatus(client, new Date('2026-01-09T15:30:00Z'))?.open).toBe(true) // 17:30 Fri
  })
})
