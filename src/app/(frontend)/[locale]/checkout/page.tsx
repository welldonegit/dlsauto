import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Checkout } from '@/components/checkout/Checkout'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { JsonLd } from '@/components/seo/JsonLd'
import { delivery } from '@/integrations/delivery'
import { isConfigured as monopayConfigured } from '@/integrations/monopay'
import { novaposhta } from '@/integrations/novaposhta'
import { isLocale, type Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getPickupPoints, getSettings } from '@/lib/data'
import { breadcrumbJsonLd, metadataBase } from '@/lib/meta'
import { formatScheduleLines } from '@/lib/schedule'
import { prepaymentOffer } from '@/lib/rules/bulky'

/**
 * Checkout `/checkout` (§8, noindex). The cart lives in the browser, so the form
 * + summary are a client island (DLSCheckout); this shell supplies the
 * settings-driven config: pickup points, payment methods, prepayment condition,
 * and whether the carrier autocomplete is available (key present → live,
 * otherwise plain text). Never cached (cart/checkout are never cached).
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}
  const dict = getDictionary(locale)
  return {
    metadataBase: metadataBase(),
    title: dict.checkout.metaTitle,
    robots: { index: false, follow: true },
  }
}

export default async function CheckoutRoutePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const dict = getDictionary(loc)

  const [settings, points] = await Promise.all([getSettings(loc), getPickupPoints(loc)])

  const pickupPoints = points.map((p) => ({
    id: p.id,
    city: p.name,
    address: p.address ?? '',
    // a line per schedule group, under the address (owner 16.12)
    hours: formatScheduleLines(p.schedule).join('\n'),
  }))

  const prepaymentAmount = prepaymentOffer(settings.payment?.prepayment)
  const payment = {
    card: settings.payment?.cardOnline ?? true,
    cod: settings.payment?.cashOnDelivery ?? true,
    // Bank transfer «на рахунок» is always available (manager sends requisites).
    account: true,
    // Only with the switch on and an amount set (prepaymentOffer, owner 19.12).
    prepayment: prepaymentAmount !== null,
  }
  const prepayment = {
    amount: prepaymentAmount,
    text: settings.payment?.prepayment?.conditionText ?? '',
  }

  const prefix = loc === 'uk' ? '' : '/ru'

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Головна', path: `${prefix}/` },
          { name: 'Оформлення замовлення', path: `${prefix}/checkout` },
        ])}
      />
      <SiteHeader locale={loc} />
      <Checkout
        locale={loc}
        minOrder={settings.minOrder ?? 500}
        pickupPoints={pickupPoints}
        payment={payment}
        prepayment={prepayment}
        npConfigured={novaposhta.isConfigured()}
        deliveryConfigured={delivery.isConfigured()}
        monopayConfigured={monopayConfigured()}
        dict={dict.checkout}
        freeLabel={dict.product.free}
      />
      <Footer locale={loc} />
    </>
  )
}
