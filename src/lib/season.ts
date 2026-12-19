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

/**
 * Seasonal page effects (DEV_CONTEXT §5): new year → snow on every page;
 * Halloween → bats, Easter → willow catkins (owner 19.12, no export) — the
 * home page only. None under prefers-reduced-motion or without a season.
 */
export type SeasonEffect = 'snow' | 'bats' | 'catkins'

export function seasonEffect(
  season: Season | null,
  { home, reducedMotion }: { home: boolean; reducedMotion: boolean },
): SeasonEffect | null {
  if (!season || reducedMotion) return null
  if (season === 'new_year') return 'snow'
  if (!home) return null
  return season === 'halloween' ? 'bats' : 'catkins'
}
