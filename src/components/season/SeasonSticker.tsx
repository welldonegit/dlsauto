'use client'

import type { Season } from '@/lib/season'

import { useSeason } from './SeasonProvider'

/**
 * Seasonal sticker (DEV_CONTEXT §5, owner 10.12): pumpkin (Геловін), hat
 * (Новий рік), Easter bread with pysanky (Великдень). Drawings are the export's
 * (DLSNewArrivals card stickers; DLSProduct over the main photo), kept as static
 * SVGs in public/images/season — their artwork colours are not UI tokens. Size,
 * place and tilt per season and surface are `.dls-sticker` rules (globals.css).
 *
 * Shown only while a season is active and the product is flagged
 * `seasonalDecor`; a separate slot from the discount badge and the running frame.
 */
const FILE: Record<Season, string> = {
  halloween: '/images/season/pumpkin.svg',
  new_year: '/images/season/hat.svg',
  easter: '/images/season/easter.svg',
}

/** The active season when this product carries the sticker, else null. */
export function useStickerSeason(decor: boolean | null | undefined): Season | null {
  const season = useSeason()
  return decor && season ? season : null
}

export function SeasonSticker({ season, on }: { season: Season; on: 'card' | 'page' }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static decorative SVG
    <img
      src={FILE[season]}
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
      className={`dls-sticker dls-sticker--${on} dls-sticker--${season}`}
    />
  )
}
