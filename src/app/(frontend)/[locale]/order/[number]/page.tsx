import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { JsonLd } from '@/components/seo/JsonLd'
import { Container } from '@/components/ui/layout'
import { isLocale, type Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getSettings } from '@/lib/data'
import { breadcrumbJsonLd, metadataBase } from '@/lib/meta'
import { DEFAULT_SCHEDULE } from '@/lib/hours'
import { dispatchDay } from '@/lib/rules/shipping'

/**
 * Order-accepted page `/order/<number>` (prompt §В, §Г noindex). Not in the
 * export (the checkout shows an inline "done" status) — built from existing
 * primitives (owner question №1). Shows only the order number + a generic
 * confirmation and the server-computed dispatch day (DEV_CONTEXT §5) — no
 * personal/order details, since the number is a guessable reference. The
 * purchase dataLayer event already fired client-side before the redirect.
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
    title: dict.order.metaTitle,
    robots: { index: false, follow: false },
  }
}

export default async function OrderAcceptedPage({
  params,
}: {
  params: Promise<{ locale: string; number: string }>
}) {
  const { locale, number } = await params
  if (!isLocale(locale)) notFound()
  const loc = locale as Locale
  const prefix = loc === 'uk' ? '' : '/ru'
  const dict = getDictionary(loc)

  const settings = await getSettings(loc)
  // Dispatch day is computed on the server from the current time (DEV_CONTEXT §5).
  const day = dispatchDay(new Date(), DEFAULT_SCHEDULE, settings.dispatchCutoffHour ?? 15)
  const dispatchText =
    day === 'today'
      ? dict.order.dispatchToday
      : day === 'tomorrow'
        ? dict.order.dispatchTomorrow
        : dict.order.dispatchMonday

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Головна', path: `${prefix}/` },
          { name: dict.order.heading, path: `${prefix}/order` },
        ])}
      />
      <SiteHeader locale={loc} />
      <main className="dls-ok">
        <Container>
          <div className="dls-ok__box">
            <span className="dls-ok__badge" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width={40}
                height={40}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            <h1 className="dls-ok__h1">{dict.order.heading}</h1>
            <p className="dls-ok__num">
              {dict.order.numberLabel}: <b>{number}</b>
            </p>
            <p className="dls-ok__text">{dict.order.thanks}</p>
            <p className="dls-ok__dispatch">
              <span className="dls-ok__dot" aria-hidden="true" />
              {dispatchText}
            </p>
            <div className="dls-ok__links">
              <Link href={`${prefix}/catalog`} className="dls-ok__btn dls-fill">
                {dict.order.toCatalog}
              </Link>
              <Link href={`${prefix}/`} className="dls-ok__link">
                {dict.order.toHome}
              </Link>
            </div>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  )
}
