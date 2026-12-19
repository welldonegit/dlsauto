'use client'

import { useSeason } from './SeasonProvider'
import { useSeasonEffect, type EffectLoaders } from './useSeasonEffect'

const HOME: EffectLoaders = {
  bats: () => import('./bats').then((m) => m.startBats),
  catkins: () => import('./catkins').then((m) => m.startCatkins),
}

/**
 * Home-page seasonal effects (DEV_CONTEXT §5) — a client island that renders
 * nothing: Halloween bats (owner 19.12, export `DLSAuto-Головна.dc.html`) and
 * Easter willow catkins (owner 19.12, no export — drawn from the design
 * system). Played once per page load, after the page `load`; the effect's code
 * is fetched only in its season; none under prefers-reduced-motion
 * (useSeasonEffect).
 */
export function HomeSeasonEffects() {
  useSeasonEffect(useSeason(), true, HOME)
  return null
}
