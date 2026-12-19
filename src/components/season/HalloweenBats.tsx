'use client'

import { useEffect } from 'react'

import { useSeason } from './SeasonProvider'

/**
 * Halloween bats on the home page (owner 19.12, DEV_CONTEXT §5; export
 * `DLSAuto-Головна.dc.html` — the home page only). A client island: renders
 * nothing; while the Halloween season is active it fetches ./bats after the
 * page `load` and plays the burst once per mount. None under
 * prefers-reduced-motion (switching it on mid-flight removes them).
 */
export function HalloweenBats() {
  const season = useSeason()

  useEffect(() => {
    if (season !== 'halloween') return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (reduce.matches) return

    let stop: (() => void) | undefined
    let cancelled = false
    const start = () => {
      void import('./bats').then((m) => {
        if (!cancelled && !reduce.matches) stop = m.startBats()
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

  return null
}
