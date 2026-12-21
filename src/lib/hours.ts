/**
 * Pickup-point working hours (PROJECT_CONTEXT §1, §5; DEV_CONTEXT §4
 * `pickup-points.schedule`). A schedule is a list of rows «days + open + close»;
 * days do not repeat across rows; a day in no row is a day off (owner 16.12).
 * The status is evaluated in Europe/Kyiv. Pure functions over an injected `now`
 * so they are testable and timezone-correct regardless of server locale.
 */
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7 // Mon..Sun

export type ScheduleRow = {
  /** Open weekdays of this row (any order, no repeats across rows). */
  days: Weekday[]
  /** Opening / closing time, minutes from midnight in Kyiv local time. */
  open: number
  close: number
}

export type Schedule = ScheduleRow[]

/** Mon–Fri 9–18, Sat 9–15 — DLSAuto, client 16.12 (PROJECT_CONTEXT §1). */
export const DEFAULT_SCHEDULE: Schedule = [
  { days: [1, 2, 3, 4, 5], open: 9 * 60, close: 18 * 60 },
  { days: [6], open: 9 * 60, close: 15 * 60 },
]

const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7]
/** Day names of the site (STAGE_RU_4: dictionary `hours`, uk and ru). */
const dayShort = (locale: Locale): readonly string[] => getDictionary(locale).hours.dayShort
// Admin messages (`validateScheduleRows`) stay Ukrainian — the admin is uk only.
const DAY_SHORT = getDictionary('uk').hours.dayShort

// ------------------------------------------------------------------ time

/** «9:00», «09:30», «24:00» → minutes; anything else → null. */
export function parseTime(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m = /^\s*(\d{1,2}):([0-5]\d)\s*$/.exec(value)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 24 || (h === 24 && min > 0)) return null
  return h * 60 + min
}

/** Minutes → «9:00» (hour without a leading zero, as on the site). */
export function formatTime(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/**
 * Minutes → the hour in a schedule line: «9», «18», «9:30» — zero minutes are
 * not written (owner 16.12). One format for every place the schedule is shown.
 */
export function formatHour(minutes: number): string {
  const m = minutes % 60
  return m ? formatTime(minutes) : String(Math.floor(minutes / 60))
}

/** No break inside: U+00A0 for spaces, U+2060 (word joiner) after a dash. */
export const NBSP = '\u00a0'
export const WJ = '\u2060'
export function keepTogether(text: string): string {
  return text.replace(/ /g, NBSP).replace(/–/g, `–${WJ}`)
}

/** Minutes → «09:00» (schema.org `opens` / `closes`). */
export function formatTime24(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

// ------------------------------------------------------------------ rows

/** The row a weekday belongs to, or undefined (a day off). */
export function hoursOn(schedule: Schedule, wd: Weekday): ScheduleRow | undefined {
  return schedule.find((r) => r.days.includes(wd))
}

export const isWorkday = (schedule: Schedule, wd: Weekday): boolean => !!hoursOn(schedule, wd)

export type ScheduleGroup = { days: Weekday[]; open: number; close: number; label: string }

function dayLabel(days: Weekday[], locale: Locale): string {
  const short = dayShort(locale)
  // Runs of neighbouring days → «Пн–Пт»; a single day → «Сб».
  const runs: Weekday[][] = []
  for (const d of days) {
    const last = runs[runs.length - 1]
    if (last && last[last.length - 1] === d - 1) last.push(d)
    else runs.push([d])
  }
  return runs
    .map((r) => (r.length === 1 ? short[r[0]] : `${short[r[0]]}–${short[r[r.length - 1]]}`))
    .join(', ')
}

/**
 * The schedule as display groups: days with the same hours form one group,
 * neighbouring days fold into a range («Пн–Пт 9–18», «Сб 9–15»; minutes only
 * when not zero, «9:30–18»). The label keeps together: no break inside a group.
 * Groups go in weekday order of their first day. Days off are not shown.
 */
export function scheduleGroups(schedule: Schedule, locale: Locale = 'uk'): ScheduleGroup[] {
  const byHours = new Map<string, Weekday[]>()
  for (const wd of WEEKDAYS) {
    const row = hoursOn(schedule, wd)
    if (!row) continue
    const key = `${row.open}-${row.close}`
    byHours.set(key, [...(byHours.get(key) ?? []), wd])
  }
  return [...byHours.entries()].map(([key, days]) => {
    const [open, close] = key.split('-').map(Number)
    return {
      days,
      open,
      close,
      // A group never breaks inside («Пн–Пт 9–18»); lines break only between groups.
      label: keepTogether(`${dayLabel(days, locale)} ${formatHour(open)}–${formatHour(close)}`),
    }
  })
}

/** One line per group — for places with room for several lines. */
export function formatScheduleLines(schedule: Schedule, locale: Locale = 'uk'): string[] {
  return scheduleGroups(schedule, locale).map((g) => g.label)
}

/** All groups in one line, comma-separated — for places with one line. */
export function formatScheduleInline(schedule: Schedule, locale: Locale = 'uk'): string {
  return formatScheduleLines(schedule, locale).join(', ')
}

/**
 * Admin and server check of the rows: every row has days and valid times,
 * closing is later than opening, no day repeats across rows. True or the error.
 */
export function validateScheduleRows(rows: unknown): true | string {
  if (rows == null) return true
  if (!Array.isArray(rows)) return 'Графік має бути списком рядків.'
  const seen = new Map<string, number>()
  for (const [i, raw] of rows.entries()) {
    const row = (raw ?? {}) as { days?: unknown; opens?: unknown; closes?: unknown }
    const n = i + 1
    const days = Array.isArray(row.days) ? row.days.map(String) : []
    if (!days.length) return `Рядок ${n}: оберіть дні.`
    const open = parseTime(row.opens)
    const close = parseTime(row.closes)
    if (open == null) return `Рядок ${n}: час відкриття — у форматі ГГ:ХХ, напр. 9:00.`
    if (close == null) return `Рядок ${n}: час закриття — у форматі ГГ:ХХ, напр. 18:00.`
    if (close <= open) return `Рядок ${n}: закриття має бути пізніше за відкриття.`
    for (const d of days) {
      const prev = seen.get(d)
      if (prev != null)
        return `Рядок ${n}: ${DAY_SHORT[Number(d)] ?? d} вже є в рядку ${prev}. Дні в рядках не повторюються.`
      seen.set(d, n)
    }
  }
  return true
}

// ------------------------------------------------------------------ status

function kyivNow(now: Date): { wd: Weekday; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const map: Record<string, Weekday> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }
  const wd = map[parts.find((p) => p.type === 'weekday')!.value]
  const hour = parseInt(parts.find((p) => p.type === 'hour')!.value, 10) % 24
  const minute = parseInt(parts.find((p) => p.type === 'minute')!.value, 10)
  return { wd, minutes: hour * 60 + minute }
}

export type OpenStatus = { open: boolean; label: string }

const nextDay = (wd: Weekday): Weekday => ((wd % 7) + 1) as Weekday

export function pickupStatus(
  now: Date,
  schedule: Schedule = DEFAULT_SCHEDULE,
  locale: Locale = 'uk',
): OpenStatus {
  const t = getDictionary(locale).hours
  const { wd, minutes } = kyivNow(now)
  const today = hoursOn(schedule, wd)

  if (today && minutes >= today.open && minutes < today.close)
    return { open: true, label: t.openNow.replace('{time}', formatTime(today.close)) }
  if (today && minutes < today.open)
    return { open: false, label: t.opensToday.replace('{time}', formatTime(today.open)) }

  // After close today, or a day off → the next working day.
  let d = nextDay(wd)
  for (let i = 1; i <= 7; i += 1, d = nextDay(d)) {
    const row = hoursOn(schedule, d)
    if (!row) continue
    // Monday is named, as before and as the dispatch line («У понеділок»).
    const when = i === 1 && d !== 1 ? t.tomorrow : t.dayWhen[d]
    return {
      open: false,
      label: t.opensOn.replace('{when}', when).replace('{time}', formatTime(row.open)),
    }
  }
  return { open: false, label: t.closed }
}

/** The DLSAuto schedule in one line — seed texts and code fallbacks use it. */
export const DEFAULT_SCHEDULE_LINE = formatScheduleInline(DEFAULT_SCHEDULE)

/** The default schedule line in a locale (STAGE_RU_4). */
export function defaultScheduleLine(locale: Locale = 'uk'): string {
  return locale === 'uk' ? DEFAULT_SCHEDULE_LINE : formatScheduleInline(DEFAULT_SCHEDULE, locale)
}
