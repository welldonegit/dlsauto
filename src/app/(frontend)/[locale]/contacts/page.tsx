import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'

import { ContactForm } from '@/components/blocks/ContactForm'
import {
  ChannelCard,
  MapEmbed,
  MapStub,
  PickupCard,
  type Channel,
  type Pickup,
} from '@/components/blocks/contacts'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { PageHeading, SectionHeading } from '@/components/ui/SectionHeading'
import { StatusDot } from '@/components/ui/StatusDot'
import { Container, Section } from '@/components/ui/layout'
import { JsonLd } from '@/components/seo/JsonLd'
import { isLocale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getPickupPoints, getSettings } from '@/lib/data'
import { mapEmbedUrl } from '@/lib/maps-embed'
import { breadcrumbJsonLd } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { defaultScheduleLine } from '@/lib/hours'
import { formatScheduleLines, pickupOpenStatus } from '@/lib/schedule'
import { storeJsonLd } from '@/lib/seo/jsonld'
import { socialHrefFor } from '@/lib/social'

// Live open/closed status depends on the current time → render per request.
export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}
  return pageMetadata({
    locale,
    path: '/contacts',
    title: getDictionary(locale).contacts.metaTitle,
    description: getDictionary(locale).contacts.metaDescription,
  })
}

export default async function ContactsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()

  const [settings, points] = await Promise.all([getSettings(locale), getPickupPoints(locale)])
  const dict = getDictionary(locale)
  const t = dict.contacts
  // Default copy per channel; overridden by settings.channelNotes when set.
  const CHANNEL_TEXT: Record<Channel['kind'], string> = {
    telegram: t.telegram,
    viber: t.viber,
    phone: t.phone.replace('{schedule}', defaultScheduleLine(locale)),
  }
  const now = new Date()
  const defaultPoint = points.find((p) => p.isDefault) ?? points[0]
  // Main-point status shown as the page status line (Запоріжжя); the cards carry
  // address + schedule only, so the status is not duplicated.
  const zpStatus = defaultPoint ? pickupOpenStatus(defaultPoint.schedule, now, locale) : null
  // Google map (batch 14): the default point's embed link, else the first point
  // that has one; re-checked here so only a Google embed is ever framed.
  const mapPoint = [defaultPoint, ...points].find(
    (p) => p?.mapEmbedUrl && mapEmbedUrl(p.mapEmbedUrl),
  )
  const mapSrc = mapPoint?.mapEmbedUrl ? mapEmbedUrl(mapPoint.mapEmbedUrl) : null
  const pickups: Pickup[] = points.map((p) => ({
    city: p.name,
    address: p.address,
    // a line per schedule group (owner 16.12)
    schedule: formatScheduleLines(p.schedule, locale).join('\n'),
    status: null,
  }))

  const phone = settings.phones?.[0]?.number
  const notes = settings.channelNotes ?? {}
  // A channel only when its link is set (empty / `#` = not set, owner 06.12).
  const telegram = socialHrefFor(settings.messengers?.telegram, locale)
  const viber = socialHrefFor(settings.messengers?.viber, locale)
  const channels: Channel[] = [
    telegram && {
      kind: 'telegram' as const,
      name: 'Telegram',
      text: notes.telegram || CHANNEL_TEXT.telegram,
      href: telegram,
      target: '_blank',
    },
    viber && {
      kind: 'viber' as const,
      name: 'Viber',
      text: notes.viber || CHANNEL_TEXT.viber,
      href: viber,
      target: '_blank',
    },
    phone && {
      kind: 'phone' as const,
      name: phone,
      text: notes.phone || CHANNEL_TEXT.phone,
      href: `tel:${phone.replace(/[^+\d]/g, '')}`,
    },
  ].filter(Boolean) as Channel[]

  const prefix = locale === 'uk' ? '' : '/ru'
  const crumbs = breadcrumbJsonLd([
    { name: dict.common.home, path: `${prefix}/` },
    { name: t.title, path: `${prefix}/contacts` },
  ])

  return (
    <>
      <JsonLd data={storeJsonLd({ settings, points })} />
      <JsonLd data={crumbs} />
      <SiteHeader locale={locale} />
      <main
        className="dls-sections dls-sections--flush-top"
        style={{ background: 'var(--color-neutral-0)', color: 'var(--color-neutral-900)' }}
      >
        {/* ----------------------------------- pickup points + channels + map */}
        <Section padTop="header" aria-label={t.sectionChannels}>
          <Container>
            <div className="grid grid-cols-1 items-stretch gap-[var(--space-32)] lg:grid-cols-2 wide:grid-cols-[minmax(0,45fr)_minmax(0,55fr)] wide:gap-[var(--space-48)]">
              <div className="flex min-w-0 flex-col" style={{ gap: 'var(--space-32)' }}>
                <div className="flex flex-col" style={{ gap: 'var(--space-16)' }}>
                  <PageHeading>{t.title}</PageHeading>
                  {zpStatus ? (
                    <p
                      style={{
                        margin: 0,
                        fontSize: 'var(--text-16)',
                        lineHeight: 'var(--text-16--line-height)',
                      }}
                    >
                      <StatusDot open={zpStatus.open}>{zpStatus.label}</StatusDot>
                    </p>
                  ) : null}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 'var(--space-12)' }}>
                  {pickups.map((p) => (
                    <PickupCard key={p.city} pickup={p} />
                  ))}
                </div>
                <div className="flex flex-col" style={{ gap: 'var(--space-12)' }}>
                  {channels.map((c) => (
                    <ChannelCard key={c.name} channel={c} />
                  ))}
                </div>
              </div>
              <div className="min-w-0">
                {mapSrc && mapPoint ? (
                  <MapEmbed
                    src={mapSrc}
                    title={t.mapTitle
                      .replace('{name}', mapPoint.name)
                      .replace('{address}', mapPoint.address ?? '')}
                  />
                ) : (
                  <MapStub markers={points.map((p) => p.name)} locale={locale} />
                )}
              </div>
            </div>
          </Container>
        </Section>

        {/* -------------------------------------------------- як нас знайти */}
        <Section band aria-label={t.sectionFind}>
          <Container>
            <div className="grid grid-cols-1 items-center gap-[var(--space-32)] lg:grid-cols-2 wide:gap-[var(--space-48)]">
              <div
                className="relative overflow-hidden"
                style={{
                  aspectRatio: '4 / 3',
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--color-neutral-200)',
                }}
              >
                <Image
                  src="/images/contacts-gate.jpg"
                  alt={t.gateAlt}
                  fill
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  style={{ objectFit: 'cover' }}
                />
              </div>
              <div className="flex min-w-0 flex-col">
                <SectionHeading>{t.findTitle}</SectionHeading>
                <p
                  className="text-14 md:text-16 wide:text-18"
                  style={{
                    margin: 'var(--space-24) 0 0',
                    color: 'var(--color-neutral-900)',
                    textWrap: 'pretty',
                  }}
                >
                  {t.findText}
                </p>
                <ul
                  className="flex flex-col"
                  style={{
                    margin: 'var(--space-32) 0 0',
                    padding: 0,
                    listStyle: 'none',
                    gap: 'var(--space-12)',
                  }}
                >
                  {t.perks.map((perk) => (
                    <li
                      key={perk}
                      className="flex items-baseline"
                      style={{
                        gap: 'var(--space-12)',
                        fontSize: 'var(--text-16)',
                        lineHeight: 'var(--text-16--line-height)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="relative shrink-0"
                        style={{
                          top: 'var(--space-8)',
                          width: 'var(--space-8)',
                          height: 'var(--space-8)',
                          borderRadius: 'var(--radius-full)',
                          background: 'var(--color-primary)',
                        }}
                      />
                      {perk}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Container>
        </Section>

        {/* -------------------------------------------------- запитати про деталь */}
        <Section aria-label={t.sectionAsk}>
          <Container>
            <div className="grid grid-cols-1 items-start gap-[var(--space-32)] lg:grid-cols-2 wide:grid-cols-[minmax(0,40fr)_minmax(0,55fr)] wide:gap-[var(--space-96)]">
              <div className="min-w-0">
                <SectionHeading>{t.askTitle}</SectionHeading>
                <p
                  className="text-14 md:text-16 wide:text-18"
                  style={{
                    margin: 'var(--space-24) 0 0',
                    color: 'var(--color-neutral-600)',
                    textWrap: 'pretty',
                  }}
                >
                  {t.askText}
                </p>
              </div>
              <div className="min-w-0">
                <ContactForm />
              </div>
            </div>
          </Container>
        </Section>
      </main>
      <Footer locale={locale} />
    </>
  )
}
