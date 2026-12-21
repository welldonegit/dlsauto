import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import {
  formatScheduleInline,
  formatScheduleLines as scheduleLines,
  parseTime,
  pickupStatus,
  scheduleGroups,
  type OpenStatus,
  type Schedule,
  type ScheduleGroup,
  type Weekday,
} from '@/lib/hours'

/**
 * Bridge between the pickup-points `schedule` rows (admin data: days + «9:00» /
 * «18:00») and the pure hours rule. No valid row → the schedule is treated as
 * unconfirmed → label "графік уточнюється" and no live status (DEV_CONTEXT §5,
 * PROJECT_CONTEXT §1). One formatter for the whole site: `formatScheduleLabel`
 * (one line) and `formatScheduleLines` (a line per group).
 */
export type PickupScheduleRow = {
  days?: readonly (string | number)[] | null
  opens?: string | null
  closes?: string | null
}

export type PickupSchedule = readonly PickupScheduleRow[] | null | undefined

const unconfirmed = (locale: Locale) => getDictionary(locale).hours.unconfirmed

export function toSchedule(s: PickupSchedule): Schedule | null {
  if (!Array.isArray(s)) return null
  const rows: Schedule = []
  for (const r of s as readonly PickupScheduleRow[]) {
    const open = parseTime(r?.opens)
    const close = parseTime(r?.closes)
    const days = (r?.days ?? [])
      .map(Number)
      .filter((d): d is Weekday => Number.isInteger(d) && d >= 1 && d <= 7)
    if (open == null || close == null || close <= open || !days.length) continue
    rows.push({ days, open, close })
  }
  return rows.length ? rows : null
}

/** One line: «Пн–Пт 9:00–18:00, Сб 9:00–15:00». */
export function formatScheduleLabel(s: PickupSchedule, locale: Locale = 'uk'): string {
  const sched = toSchedule(s)
  return sched ? formatScheduleInline(sched, locale) : unconfirmed(locale)
}

/** A line per group: [«Пн–Пт 9:00–18:00», «Сб 9:00–15:00»]. */
export function formatScheduleLines(s: PickupSchedule, locale: Locale = 'uk'): string[] {
  const sched = toSchedule(s)
  return sched ? scheduleLines(sched, locale) : [unconfirmed(locale)]
}

/** Display groups (schema.org: one `OpeningHoursSpecification` per group). */
export function pickupScheduleGroups(s: PickupSchedule, locale: Locale = 'uk'): ScheduleGroup[] {
  const sched = toSchedule(s)
  return sched ? scheduleGroups(sched, locale) : []
}

export function pickupOpenStatus(
  s: PickupSchedule,
  now: Date,
  locale: Locale = 'uk',
): OpenStatus | null {
  const sched = toSchedule(s)
  return sched ? pickupStatus(now, sched, locale) : null
}
