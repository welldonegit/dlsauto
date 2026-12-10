/**
 * Report periods (stage 7). The sale date is the order's creation day in Kyiv
 * time; a period is a half-open range of instants [from, to) between Kyiv
 * midnights. The comparison period is the same calendar dates one year earlier
 * (29 Feb → 28 Feb).
 */

export const TIME_ZONE = 'Europe/Kyiv'

export const PERIOD_PRESETS = ['today', '7d', 'month', 'lastMonth', 'year', 'custom'] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  today: 'Сьогодні',
  '7d': '7 днів',
  month: 'Цей місяць',
  lastMonth: 'Минулий місяць',
  year: 'Цей рік',
  custom: 'Свій період',
}

export function isPeriodPreset(v: unknown): v is PeriodPreset {
  return typeof v === 'string' && (PERIOD_PRESETS as readonly string[]).includes(v)
}

/** A calendar day (Kyiv). */
export type Day = { y: number; m: number; d: number }

export type Range = {
  from: Date
  to: Date
  /** Inclusive first and last calendar day, for labels and the custom form. */
  firstDay: Day
  lastDay: Day
}

export type Period = { preset: PeriodPreset; current: Range; previous: Range }

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (x: Day) => `${x.y}-${pad(x.m)}-${pad(x.d)}`

export function parseDay(s: string | null | undefined): Day | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '')
  if (!m) return null
  const day = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
  const t = new Date(Date.UTC(day.y, day.m - 1, day.d))
  return t.getUTCFullYear() === day.y && t.getUTCMonth() === day.m - 1 && t.getUTCDate() === day.d
    ? day
    : null
}

function addDays(x: Day, n: number): Day {
  const t = new Date(Date.UTC(x.y, x.m - 1, x.d + n))
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

function minusYear(x: Day): Day {
  return { y: x.y - 1, m: x.m, d: Math.min(x.d, daysInMonth(x.y - 1, x.m)) }
}

const cmp = (a: Day, b: Day) => dayKey(a).localeCompare(dayKey(b))

/** Wall-clock parts of an instant in the time zone. */
function zonedParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return {
    y: get('year'),
    m: get('month'),
    d: get('day'),
    h: get('hour'),
    mi: get('minute'),
    s: get('second'),
  }
}

/** The calendar day of an instant in Kyiv. */
export function kyivDay(at: Date): Day {
  const { y, m, d } = zonedParts(at, TIME_ZONE)
  return { y, m, d }
}

/** The instant of Kyiv midnight that starts `x` (DST-safe). */
export function kyivMidnight(x: Day): Date {
  const guess = Date.UTC(x.y, x.m - 1, x.d)
  let t = guess
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(t), TIME_ZONE)
    const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - t
    t = guess - offset
  }
  return new Date(t)
}

function range(first: Day, last: Day): Range {
  return {
    from: kyivMidnight(first),
    to: kyivMidnight(addDays(last, 1)),
    firstDay: first,
    lastDay: last,
  }
}

/**
 * Resolve a preset at `now`. «Цей місяць» / «Цей рік» run to today; «7 днів» is
 * today and the six days before. «Свій період» takes inclusive `from`/`to` days
 * (swapped if reversed); a missing or broken custom range falls back to today.
 */
export function resolvePeriod(
  preset: PeriodPreset,
  now: Date,
  custom?: { from?: string | null; to?: string | null },
): Period {
  const today = kyivDay(now)
  let first: Day
  let last: Day = today
  let p: PeriodPreset = preset
  switch (preset) {
    case 'today':
      first = today
      break
    case '7d':
      first = addDays(today, -6)
      break
    case 'month':
      first = { ...today, d: 1 }
      break
    case 'lastMonth': {
      const start = { ...today, d: 1 }
      last = addDays(start, -1)
      first = { ...last, d: 1 }
      break
    }
    case 'year':
      first = { y: today.y, m: 1, d: 1 }
      break
    case 'custom': {
      const a = parseDay(custom?.from)
      const b = parseDay(custom?.to)
      if (a && b) {
        ;[first, last] = cmp(a, b) <= 0 ? [a, b] : [b, a]
      } else {
        first = today
        p = 'today'
      }
      break
    }
  }
  return {
    preset: p,
    current: range(first, last),
    previous: range(minusYear(first), minusYear(last)),
  }
}

/** «1–10 груд. 2026» style label of a range. */
export function rangeLabel(r: Range): string {
  const fmt = (x: Day) => `${pad(x.d)}.${pad(x.m)}.${x.y}`
  return cmp(r.firstDay, r.lastDay) === 0
    ? fmt(r.firstDay)
    : `${fmt(r.firstDay)} – ${fmt(r.lastDay)}`
}
