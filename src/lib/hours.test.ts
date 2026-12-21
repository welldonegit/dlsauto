import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SCHEDULE,
  DEFAULT_SCHEDULE_LINE,
  formatHour,
  formatScheduleInline,
  keepTogether,
  formatScheduleLines,
  parseTime,
  pickupStatus,
  scheduleGroups,
  type Schedule,
  validateScheduleRows,
} from './hours'

const h = (hh: number, mm = 0) => hh * 60 + mm
/** The text as read: no-break space → space, word joiner dropped. */
const plain = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '')
const plainAll = (xs: string[]) => xs.map(plain)

// January → Europe/Kyiv is EET (UTC+2), no DST, so these instants are stable.
// 2026-01-05 is Monday, 01-09 Friday, 01-10 Saturday, 01-11 Sunday.
describe('pickupStatus (Europe/Kyiv, Пн–Пт 9–18, Сб 9–15)', () => {
  it('open during working hours', () => {
    const s = pickupStatus(new Date('2026-01-05T12:00:00Z')) // 14:00 Mon
    expect(s).toEqual({ open: true, label: 'Зараз відкрито, працюємо до 18:00' })
  })

  it('opening and closing minute are the bounds (open at 9:00, closed at 18:00)', () => {
    expect(pickupStatus(new Date('2026-01-05T07:00:00Z')).open).toBe(true) // 9:00 Mon
    expect(pickupStatus(new Date('2026-01-05T06:59:00Z')).open).toBe(false) // 8:59 Mon
    expect(pickupStatus(new Date('2026-01-05T15:59:00Z')).open).toBe(true) // 17:59 Mon
    expect(pickupStatus(new Date('2026-01-05T16:00:00Z')).open).toBe(false) // 18:00 Mon
  })

  it('closed before opening → today', () => {
    const s = pickupStatus(new Date('2026-01-05T06:00:00Z')) // 08:00 Mon
    expect(s).toEqual({ open: false, label: 'Зачинено, відкриємось сьогодні о 9:00' })
  })

  it('closed after closing on a weekday → tomorrow', () => {
    const s = pickupStatus(new Date('2026-01-05T17:00:00Z')) // 19:00 Mon
    expect(s).toEqual({ open: false, label: 'Зачинено, відкриємось завтра о 9:00' })
  })

  it('Saturday has its own hours: open at 14:00, closed at 15:00 → Monday', () => {
    expect(pickupStatus(new Date('2026-01-10T12:00:00Z'))).toEqual({
      open: true,
      label: 'Зараз відкрито, працюємо до 15:00',
    }) // 14:00 Sat
    expect(pickupStatus(new Date('2026-01-10T13:00:00Z'))).toEqual({
      open: false,
      label: 'Зачинено, відкриємось у понеділок о 9:00',
    }) // 15:00 Sat
  })

  it('Friday evening → tomorrow (Saturday works)', () => {
    const s = pickupStatus(new Date('2026-01-09T17:00:00Z')) // 19:00 Fri
    expect(s.label).toBe('Зачинено, відкриємось завтра о 9:00')
  })

  it('closed all Sunday → Monday', () => {
    const s = pickupStatus(new Date('2026-01-11T12:00:00Z')) // 14:00 Sun
    expect(s).toEqual({ open: false, label: 'Зачинено, відкриємось у понеділок о 9:00' })
  })

  it('a day further than tomorrow is named, minutes kept', () => {
    const sched: Schedule = [{ days: [3], open: h(10, 30), close: h(12) }]
    const s = pickupStatus(new Date('2026-01-05T12:00:00Z'), sched) // Mon → Wed
    expect(s).toEqual({ open: false, label: 'Зачинено, відкриємось у середу о 10:30' })
  })
})

describe('schedule format', () => {
  it('one line per group, neighbouring days fold into a range', () => {
    expect(plainAll(formatScheduleLines(DEFAULT_SCHEDULE))).toEqual(['Пн–Пт 9–18', 'Сб 9–15'])
    expect(plain(formatScheduleInline(DEFAULT_SCHEDULE))).toBe('Пн–Пт 9–18, Сб 9–15')
    expect(DEFAULT_SCHEDULE_LINE).toBe(formatScheduleInline(DEFAULT_SCHEDULE))
  })

  it('a single row → one line', () => {
    const one: Schedule = [{ days: [6, 1, 2, 3, 4, 5], open: h(9), close: h(17) }]
    expect(plainAll(formatScheduleLines(one))).toEqual(['Пн–Сб 9–17'])
    expect(plain(formatScheduleInline(one))).toBe('Пн–Сб 9–17')
  })

  it('rows with the same hours make one group; gaps stay visible', () => {
    const s: Schedule = [
      { days: [1, 2], open: h(9), close: h(18) },
      { days: [4], open: h(9), close: h(18) },
      { days: [3], open: h(10), close: h(14) },
    ]
    expect(plainAll(scheduleGroups(s).map((g) => g.label))).toEqual(['Пн–Вт, Чт 9–18', 'Ср 10–14'])
  })

  it('days off are not shown, groups in weekday order', () => {
    const s: Schedule = [
      { days: [6], open: h(9), close: h(15) },
      { days: [1, 2, 3, 4, 5], open: h(9), close: h(18) },
    ]
    expect(plain(formatScheduleInline(s))).toBe('Пн–Пт 9–18, Сб 9–15')
    expect(formatScheduleLines([])).toEqual([])
  })

  it('zero minutes are not written, other minutes are', () => {
    expect(formatHour(h(9))).toBe('9')
    expect(formatHour(h(18))).toBe('18')
    expect(formatHour(h(9, 30))).toBe('9:30')
    expect(formatHour(h(0, 5))).toBe('0:05')
    const s: Schedule = [{ days: [1, 2, 3, 4, 5], open: h(9, 30), close: h(18) }]
    expect(plain(formatScheduleInline(s))).toBe('Пн–Пт 9:30–18')
  })

  it('a group never breaks inside; lines break only between groups', () => {
    const line = formatScheduleInline(DEFAULT_SCHEDULE)
    const groups = line.split(', ')
    expect(groups).toHaveLength(2) // the only ordinary space is between groups
    for (const g of groups) {
      expect(g).not.toMatch(/ /) // no breakable space inside
      expect(g).not.toMatch(/–(?!\u2060)/) // every dash is followed by a word joiner
    }
    expect(groups[0]).toBe('Пн–\u2060Пт\u00a09–\u206018')
    // keepTogether: a whole text, as written into the seed and the base
    expect(keepTogether('Сб 9–15')).toBe('Сб\u00a09–\u206015')
  })
})

describe('parseTime', () => {
  it('reads H:MM and HH:MM, up to 24:00', () => {
    expect(parseTime('9:00')).toBe(540)
    expect(parseTime('09:30')).toBe(570)
    expect(parseTime(' 18:00 ')).toBe(1080)
    expect(parseTime('24:00')).toBe(1440)
  })
  it('refuses anything else', () => {
    for (const v of ['9', '9.00', '25:00', '24:30', '9:60', '', null, 9])
      expect(parseTime(v)).toBeNull()
  })
})

describe('validateScheduleRows', () => {
  const row = (days: string[], opens = '9:00', closes = '18:00') => ({ days, opens, closes })
  it('accepts the client schedule and an empty list', () => {
    expect(
      validateScheduleRows([row(['1', '2', '3', '4', '5']), row(['6'], '9:00', '15:00')]),
    ).toBe(true)
    expect(validateScheduleRows([])).toBe(true)
    expect(validateScheduleRows(null)).toBe(true)
  })
  it('refuses a repeated day', () => {
    expect(validateScheduleRows([row(['1', '2']), row(['2', '3'])])).toMatch(/Вт вже є в рядку 1/)
  })
  it('refuses closing not later than opening', () => {
    expect(validateScheduleRows([row(['1'], '18:00', '9:00')])).toMatch(/пізніше/)
    expect(validateScheduleRows([row(['1'], '9:00', '9:00')])).toMatch(/пізніше/)
  })
  it('refuses a row without days or with a bad time', () => {
    expect(validateScheduleRows([row([])])).toMatch(/оберіть дні/)
    expect(validateScheduleRows([row(['1'], '9')])).toMatch(/відкриття/)
    expect(validateScheduleRows([row(['1'], '9:00', '18')])).toMatch(/закриття/)
  })
})

describe('ru (STAGE_RU_4)', () => {
  it('day names and status in ru, uk unchanged', () => {
    expect(plainAll(formatScheduleLines(DEFAULT_SCHEDULE, 'ru'))).toEqual(['Пн–Пт 9–18', 'Сб 9–15'])
    const sun = { days: [7 as const], open: 10 * 60, close: 14 * 60 }
    expect(plain(formatScheduleInline([sun], 'ru'))).toBe('Вс 10–14')
    expect(plain(formatScheduleInline([sun]))).toBe('Нд 10–14')
    expect(pickupStatus(new Date('2026-01-05T12:00:00Z'), DEFAULT_SCHEDULE, 'ru').label).toBe(
      'Сейчас открыто, работаем до 18:00',
    )
    expect(pickupStatus(new Date('2026-01-05T06:00:00Z'), DEFAULT_SCHEDULE, 'ru').label).toBe(
      'Закрыто, откроемся сегодня в 9:00',
    )
    // Sat 19:00 → Monday, named
    expect(pickupStatus(new Date('2026-01-10T17:00:00Z'), DEFAULT_SCHEDULE, 'ru').label).toBe(
      'Закрыто, откроемся в понедельник в 9:00',
    )
    expect(pickupStatus(new Date('2026-01-10T17:00:00Z')).label).toBe(
      'Зачинено, відкриємось у понеділок о 9:00',
    )
  })
})
