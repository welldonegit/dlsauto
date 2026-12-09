import { Breadcrumbs } from '@/components/layout/Breadcrumbs'
import { Container } from '@/components/ui/layout'
import { RichTextNodes, splitLexicalSections, type LexRoot } from '@/components/ui/RichText'
import type { Locale } from '@/i18n/config'
import { PageHeading } from '@/components/ui/SectionHeading'

/**
 * Shared layout for the two legal pages (STAGE_3A §2): breadcrumb, H1, "updated"
 * date and the rich-text body, one section per H2. Оферта additionally shows the
 * ФОП requisites from settings. The content itself is a richText block from
 * Payload.
 */

export type LegalLabels = {
  home: string
  contents: string
  updated: string
  requisites: string
  phone: string
  email: string
  shopAddress: string
}

/** ФОП requisites (settings.fop) + the shop contacts from settings / the default
 * pickup point (owner 09.12). An empty value hides its row. */
export type Requisites = {
  name?: string | null
  edrpou?: string | null
  address?: string | null
  phone?: string | null
  email?: string | null
  shopAddress?: string | null
}

function formatUpdated(iso: string | undefined, locale: Locale): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const fmt = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'uk-UA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  // Drop the trailing " р." / " г." era marker some locales append.
  return fmt.format(date).replace(/\s*[гр]\.$/u, '')
}

export function LegalPage({
  title,
  content,
  updatedAt,
  locale,
  labels,
  requisites,
}: {
  title: string
  content: LexRoot
  updatedAt?: string
  locale: Locale
  labels: LegalLabels
  requisites?: Requisites
}) {
  const sections = splitLexicalSections(content)
  const hasRequisites =
    !!requisites &&
    !!(
      requisites.name ||
      requisites.edrpou ||
      requisites.address ||
      requisites.phone ||
      requisites.email ||
      requisites.shopAddress
    )

  const updated = formatUpdated(updatedAt, locale)
  const homeHref = locale === 'uk' ? '/' : '/ru'

  return (
    // bottom = the section gap before the footer (batch 13)
    <Container
      className="pb-[var(--space-64)] lg:pb-[var(--space-96)]"
      style={{ paddingTop: 'var(--space-24)' }}
    >
      <Breadcrumbs items={[{ label: labels.home, href: homeHref }, { label: title }]} />
      <PageHeading style={{ margin: 'var(--space-16) 0 0', textWrap: 'balance' }}>
        {title}
      </PageHeading>
      {updated ? (
        <p
          className="text-14"
          style={{ margin: 'var(--space-8) 0 0', color: 'var(--color-neutral-600)' }}
        >
          {labels.updated} {updated}
        </p>
      ) : null}

      <article
        className="flex min-w-0 flex-col gap-[var(--space-48)] text-14 md:text-16 lg:gap-[var(--space-64)] wide:text-18"
        style={{
          marginTop: 'var(--space-48)',
          maxWidth: '47.5rem',
          color: 'var(--color-neutral-900)',
        }}
      >
        {sections.map((s) => (
          <section
            key={s.id}
            id={s.title ? s.id : undefined}
            style={{ scrollMarginTop: 'var(--space-96)' }}
          >
            <RichTextNodes nodes={s.nodes} />
          </section>
        ))}
        {hasRequisites ? (
          <section id="sec-requisites" style={{ scrollMarginTop: 'var(--space-96)' }}>
            <div className="flex flex-col" style={{ gap: 'var(--space-16)' }}>
              <h2
                className="text-24 font-semibold lg:text-28"
                style={{ margin: 0, letterSpacing: '-0.02em' }}
              >
                {labels.requisites}
              </h2>
              <dl className="flex flex-col" style={{ margin: 0, gap: 'var(--space-8)' }}>
                {requisites?.name ? <RequisiteRow value={requisites.name} /> : null}
                {requisites?.edrpou ? (
                  <RequisiteRow label="ЄДРПОУ / ІПН" value={requisites.edrpou} />
                ) : null}
                {requisites?.address ? <RequisiteRow value={requisites.address} /> : null}
                {requisites?.phone ? (
                  <RequisiteRow label={labels.phone} value={requisites.phone} />
                ) : null}
                {requisites?.email ? (
                  <RequisiteRow label={labels.email} value={requisites.email} />
                ) : null}
                {requisites?.shopAddress ? (
                  <RequisiteRow label={labels.shopAddress} value={requisites.shopAddress} />
                ) : null}
              </dl>
            </div>
          </section>
        ) : null}
      </article>
    </Container>
  )
}

function RequisiteRow({ label, value }: { label?: string; value: string }) {
  return (
    <div style={{ margin: 0 }}>
      {label ? <span style={{ color: 'var(--color-neutral-600)' }}>{label}: </span> : null}
      <span>{value}</span>
    </div>
  )
}
