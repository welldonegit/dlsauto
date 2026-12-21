import { getBrands, getVehicleCards } from '@/lib/data'
import type { Locale } from '@/i18n/config'
import { brandLogoMap, toVehicleTabs, vehicleBlockSettings } from '@/lib/homeVehicleTabs'
import type { Media } from '@/payload-types'

import { getDictionary } from '@/i18n/dictionaries'

import type { BlockComponentProps } from './BlockRenderer'
import { VehicleCarousel } from './VehicleCarousel'

/**
 * "Запчастини на пікапи / позашляховики" (DLSPickups / DLSSuvs). Both are the
 * same video-banner + model-tab carousel (VehicleCarousel), differing only by
 * body type, copy and video. Models with in-stock parts come from Payload
 * (DEV_CONTEXT §5); each tab's cards are the block's pinned parts of that model,
 * then that model's other products (getVehicleCards). Only the tab
 * shown on load carries its cards; the others load on switch (toVehicleTabs,
 * /api/home/vehicle-cards — home weight A6).
 */
function videoUrl(m: number | Media | null | undefined): string | null {
  return m && typeof m === 'object' ? (m.url ?? null) : null
}

async function renderVehicle(
  bodyType: 'pickup' | 'suv',
  heading: string,
  subheading: string,
  video: number | Media | null | undefined,
  settings: { limit: number; pinnedIds: number[] },
  locale: Locale,
  copy: { allLabel: string; videoLabel: string; ariaLabel: string; titleId: string },
) {
  const [groups, brands] = await Promise.all([
    getVehicleCards(bodyType, locale, settings.limit, settings.pinnedIds),
    getBrands(),
  ])
  if (!groups.length) return null

  const models = toVehicleTabs(groups, brandLogoMap(brands))

  const prefix = locale === 'uk' ? '' : '/ru'

  return (
    <VehicleCarousel
      title={heading}
      subtitle={subheading}
      allHref={`${prefix}/catalog?body=${bodyType}`}
      allLabel={copy.allLabel}
      videoSrc={videoUrl(video)}
      videoLabel={copy.videoLabel}
      models={models}
      source={{ body: bodyType, locale }}
      ariaLabel={copy.ariaLabel}
      titleId={copy.titleId}
    />
  )
}

export function PickupsBlock({
  heading,
  subheading,
  video,
  limit,
  pinned,
  locale,
}: BlockComponentProps<'pickupsParts'>) {
  const t = getDictionary(locale).blocks
  return renderVehicle(
    'pickup',
    heading ?? t.pickups,
    subheading ?? '',
    video,
    vehicleBlockSettings({ limit, pinned }),
    locale,
    {
      allLabel: t.pickupsAll,
      videoLabel: t.pickupsVideo,
      ariaLabel: t.pickupsAria,
      titleId: 'pickups-title',
    },
  )
}

export function SuvsBlock({
  heading,
  subheading,
  video,
  limit,
  pinned,
  locale,
}: BlockComponentProps<'suvsParts'>) {
  const t = getDictionary(locale).blocks
  return renderVehicle(
    'suv',
    heading ?? t.suvs,
    subheading ?? '',
    video,
    vehicleBlockSettings({ limit, pinned }),
    locale,
    {
      allLabel: t.suvsAll,
      videoLabel: t.suvsVideo,
      ariaLabel: t.suvsAria,
      titleId: 'suvs-title',
    },
  )
}
