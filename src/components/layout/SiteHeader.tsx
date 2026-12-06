import type { Locale } from '@/i18n/config'
import { getHasPromo, getMegaMenu, getPickupPoints, getSettings, getWarrantyHref } from '@/lib/data'
import { formatScheduleLabel } from '@/lib/schedule'
import { socialHref } from '@/lib/social'

import { Header } from './Header'

/**
 * Server wrapper that feeds the (client) Header with data from `settings`, the
 * default `pickup-points` schedule and the catalog mega-menu (brands, models,
 * categories). Layout is unchanged — only the values now come from the admin.
 */
export async function SiteHeader({ locale = 'uk' }: { locale?: Locale } = {}) {
  const [settings, points, menu, warrantyHref, hasPromo] = await Promise.all([
    getSettings(locale),
    getPickupPoints(locale),
    getMegaMenu(locale),
    getWarrantyHref(locale),
    getHasPromo(),
  ])
  const phone = settings.phones?.[0]?.number ?? undefined
  const phoneHref = phone ? `tel:${phone.replace(/[^+\d]/g, '')}` : undefined
  const defaultPoint = points.find((p) => p.isDefault) ?? points[0]
  const hours = defaultPoint ? formatScheduleLabel(defaultPoint.schedule) : undefined

  return (
    <Header
      phone={phone}
      phoneHref={phoneHref}
      hours={hours}
      telegramHref={socialHref(settings.messengers?.telegram) ?? undefined}
      viberHref={socialHref(settings.messengers?.viber) ?? undefined}
      menu={menu}
      locale={locale}
      dispatchNote={settings.headerNote ?? undefined}
      warrantyHref={warrantyHref ?? undefined}
      hasPromo={hasPromo}
      showLanguageSwitcher={!!settings.showLanguageSwitcher}
    />
  )
}
