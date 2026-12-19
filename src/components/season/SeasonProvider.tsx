'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'

import { activeSeason, type Season, type SeasonConfig } from '@/lib/season'

import { useSeasonEffect, type EffectLoaders } from './useSeasonEffect'

/**
 * Seasonal mode on the page (DEV_CONTEXT §5, owner 10.12). The layout hands in
 * `settings.season` (cached, reset by the settings revalidate hook — a switch in
 * the admin shows on the next request); the active season is resolved here,
 * on the client (no current time on the server's top level, ADR 0009).
 *
 * - `useSeason()` — the active season, for the card / product-page stickers.
 * - New year → snow on every page: the canvas code (./snow) is fetched only
 *   then, after the page `load`, and never under prefers-reduced-motion
 *   (useSeasonEffect).
 */
const SeasonContext = createContext<Season | null>(null)

export const useSeason = () => useContext(SeasonContext)

const SNOW: EffectLoaders = { snow: () => import('./snow').then((m) => m.startSnow) }

export function SeasonProvider({
  config,
  children,
}: {
  config: SeasonConfig | null | undefined
  children: ReactNode
}) {
  const [season] = useState(() => activeSeason(config, new Date()))

  useSeasonEffect(season, false, SNOW)

  return <SeasonContext.Provider value={season}>{children}</SeasonContext.Provider>
}
