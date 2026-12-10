'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

import { activeSeason, type Season, type SeasonConfig } from '@/lib/season'

/**
 * Seasonal mode on the page (DEV_CONTEXT §5, owner 10.12). The layout hands in
 * `settings.season` (cached, reset by the settings revalidate hook — a switch in
 * the admin shows on the next request); the active season is resolved here,
 * on the client (no current time on the server's top level, ADR 0009).
 *
 * - `useSeason()` — the active season, for the card / product-page stickers.
 * - New year → snow: the canvas code (./snow) is fetched only then, after the
 *   page `load`, and never under prefers-reduced-motion.
 */
const SeasonContext = createContext<Season | null>(null)

export const useSeason = () => useContext(SeasonContext)

export function SeasonProvider({
  config,
  children,
}: {
  config: SeasonConfig | null | undefined
  children: ReactNode
}) {
  const [season] = useState(() => activeSeason(config, new Date()))

  useEffect(() => {
    if (season !== 'new_year') return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (reduce.matches) return

    let stop: (() => void) | undefined
    let cancelled = false
    const start = () => {
      void import('./snow').then((m) => {
        if (!cancelled && !reduce.matches) stop = m.startSnow()
      })
    }
    const onLoad = () => start()
    if (document.readyState === 'complete') start()
    else window.addEventListener('load', onLoad, { once: true })
    const onReduce = () => {
      if (reduce.matches) {
        stop?.()
        stop = undefined
      }
    }
    reduce.addEventListener('change', onReduce)

    return () => {
      cancelled = true
      window.removeEventListener('load', onLoad)
      reduce.removeEventListener('change', onReduce)
      stop?.()
      stop = undefined
    }
  }, [season])

  return <SeasonContext.Provider value={season}>{children}</SeasonContext.Provider>
}
