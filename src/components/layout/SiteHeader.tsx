import type { Locale } from '@/i18n/config'
import { getHasPromo, getMegaMenu, getPickupPoints, getSettings } from '@/lib/data'
import { formatScheduleLabel } from '@/lib/schedule'
import { socialHrefFor } from '@/lib/social'

import { Header } from './Header'

/**
 * Server wrapper that feeds the (client) Header with data from `settings`, the
 * default `pickup-points` schedule and the catalog mega-menu (brands, models,
 * categories). Layout is unchanged — only the values now come from the admin.
 */
export async function SiteHeader({ locale = 'uk' }: { locale?: Locale } = {}) {
  const [settings, points, menu, hasPromo] = await Promise.all([
    getSettings(locale),
    getPickupPoints(locale),
    getMegaMenu(locale),
    getHasPromo(),
  ])
  const phone = settings.phones?.[0]?.number ?? undefined
  const phoneHref = phone ? `tel:${phone.replace(/[^+\d]/g, '')}` : undefined
  const defaultPoint = points.find((p) => p.isDefault) ?? points[0]
  const hours = defaultPoint ? formatScheduleLabel(defaultPoint.schedule, locale) : undefined

  return (
    <Header
      phone={phone}
      phoneHref={phoneHref}
      hours={hours}
      telegramHref={socialHrefFor(settings.messengers?.telegram, locale) ?? undefined}
      viberHref={socialHrefFor(settings.messengers?.viber, locale) ?? undefined}
      menu={menu}
      locale={locale}
      dispatchNote={settings.headerNote ?? undefined}
      warrantyHref={`${locale === 'uk' ? '' : '/ru'}/warranty`}
      hasPromo={hasPromo}
      showLanguageSwitcher={!!settings.showLanguageSwitcher}
    />
  )
}
