import type { Setting } from '@/payload-types'

/**
 * Seasonal mode (DEV_CONTEXT §5, owner 10.12). `settings.season` holds the
 * chosen season, a manual switch and an optional date range. The active season
 * is resolved on the client (no current time on the server's top level —
 * ADR 0009), by calendar day in Europe/Kyiv:
 *
 * - `current = none` → off;
 * - `manualOverride` → on, dates ignored;
 * - otherwise on while today (Kyiv) lies within [dateFrom, dateTo], both ends
 *   inclusive; an empty end is open (no dates at all → on).
 */
export type Season = 'halloween' | 'new_year' | 'easter'

export type SeasonConfig = Pick<
  NonNullable<Setting['season']>,
  'current' | 'manualOverride' | 'dateFrom' | 'dateTo'
>

const kyivDay = (d: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)

export function activeSeason(cfg: SeasonConfig | null | undefined, now: Date): Season | null {
  const cur = cfg?.current
  if (!cur || cur === 'none') return null
  if (cfg.manualOverride) return cur
  const today = kyivDay(now)
  if (cfg.dateFrom && kyivDay(new Date(cfg.dateFrom)) > today) return null
  if (cfg.dateTo && kyivDay(new Date(cfg.dateTo)) < today) return null
  return cur
}
