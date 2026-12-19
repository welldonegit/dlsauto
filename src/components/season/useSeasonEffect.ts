'use client'

import { useEffect } from 'react'

import { seasonEffect, type Season, type SeasonEffect } from '@/lib/season'

/** Starts an effect; `onDone` when it ends by itself. Returns a stop function. */
export type StartEffect = (onDone: () => void) => () => void
export type EffectLoaders = Partial<Record<SeasonEffect, () => Promise<StartEffect>>>

// Effects that already played to the end in this page load (bats, catkins: once).
const played = new Set<SeasonEffect>()

/**
 * Shared start of the seasonal effects (snow — SeasonProvider; bats, catkins —
 * HomeSeasonEffects). Which effect — `seasonEffect` (DEV_CONTEXT §5). Its code
 * is fetched only then, after the page `load`; never under
 * prefers-reduced-motion (switching it on mid-flight stops the effect). An
 * effect that ended by itself is not replayed until the page is reloaded; one
 * stopped early (unmount, StrictMode's second mount in dev) may start again.
 */
export function useSeasonEffect(season: Season | null, home: boolean, loaders: EffectLoaders) {
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const effect = seasonEffect(season, { home, reducedMotion: reduce.matches })
    const load = effect ? loaders[effect] : undefined
    if (!effect || !load || played.has(effect)) return

    let stop: (() => void) | undefined
    let cancelled = false
    const start = () => {
      void load().then((run) => {
        if (cancelled || reduce.matches) return
        stop = run(() => {
          played.add(effect)
          stop = undefined
        })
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
  }, [season, home, loaders])
}
