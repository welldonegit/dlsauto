import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Breadcrumbs } from '@/components/layout/Breadcrumbs'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { JsonLd } from '@/components/seo/JsonLd'
import { ProseHeading } from '@/components/ui/RichText'
import { PageHeading, SectionHeading } from '@/components/ui/SectionHeading'
import { Container, Section } from '@/components/ui/layout'
import { FormatTags, itemLines } from '@/components/vacancies/FormatTags'
import { ScrollToButton } from '@/components/vacancies/ScrollToButton'
import { VacancyForm } from '@/components/vacancies/VacancyForm'
import { isLocale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getVacancy } from '@/lib/data'
import { breadcrumbJsonLd } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { clamp } from '@/lib/seo/templates'

/**
 * Vacancy page `/vacancies/<slug>` (STAGE_VACANCIES). Composition from the export
 * (docs/design-export/DLSAuto-Вакансія): crumbs, dark title card + info
 * panel (format tags, direction / experience / salary, scroll to the form), the
 * description blocks, the reply form. Look from the design system (owner 08.12).
 * Unpublished or unknown slug → 404.
 */

type Params = { locale: string; slug: string }

const FORM_ID = 'vacancy-form'

const card = {
  boxSizing: 'border-box' as const,
  borderRadius: 'var(--radius-lg)',
}
const cardPad = 'px-[var(--space-16)] py-[var(--space-24)] md:p-[var(--space-32)]'

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { locale, slug } = await params
  if (!isLocale(locale)) return {}
  const v = await getVacancy(slug, locale)
  if (!v) return {}
  const t = getDictionary(locale).vacancies
  // Title — the export's «<назва> — Вакансії DLSAuto»; description — the vacancy's
  // own facts and the first description block, nothing invented.
  const facts = [
    v.direction ? `${t.direction}: ${v.direction}` : '',
    v.experience ? `${t.experience}: ${v.experience}` : '',
    v.salary ? `${t.salary}: ${v.salary}` : '',
  ].filter(Boolean)
  const first = v.sections?.[0]
  const lead = first ? `${first.title}: ${itemLines(first.items).join(' ')}` : ''
  return pageMetadata({
    locale,
    path: `/vacancies/${v.slug}`,
    title: clamp(t.vacancyMetaTitle.replace('{title}', v.title), 60),
    description: clamp(
      [`${v.title}. ${facts.join('. ')}`, lead].filter(Boolean).join('. ').trim(),
      155,
    ),
  })
}

export default async function VacancyPage({ params }: { params: Promise<Params> }) {
  const { locale, slug } = await params
  if (!isLocale(locale)) notFound()
  const v = await getVacancy(slug, locale)
  if (!v) notFound()

  const dict = getDictionary(locale)
  const t = dict.vacancies
  const prefix = locale === 'uk' ? '' : '/ru'
  const homeHref = prefix || '/'
  const listHref = `${prefix}/vacancies`
  const sections = (v.sections ?? []).filter((s) => s.title)
  const facts = [
    [t.direction, v.direction],
    [t.experience, v.experience],
    [t.salary, v.salary],
  ].filter((f): f is [string, string] => Boolean(f[1]))

  const crumbs = breadcrumbJsonLd([
    { name: dict.common.home, path: homeHref },
    { name: t.title, path: listHref },
    { name: v.title, path: `${listHref}/${v.slug}` },
  ])

  return (
    <>
      <JsonLd data={crumbs} />
      <SiteHeader locale={locale} />
      <main
        className="dls-sections dls-sections--flush-top"
        style={{ background: 'var(--color-neutral-0)', color: 'var(--color-neutral-900)' }}
      >
        {/* ------------------------------------------------------ first screen */}
        <Section padTop="header" aria-label={v.title}>
          <Container>
            <Breadcrumbs
              locale={locale}
              items={[
                { label: dict.common.home, href: homeHref },
                { label: t.title, href: listHref },
                { label: v.title },
              ]}
            />
            <div
              className="mt-[var(--space-24)] grid grid-cols-1 items-stretch lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
              style={{ gap: 'var(--space-24)' }}
            >
              <div
                className={`flex min-h-[var(--space-240)] min-w-0 flex-col justify-end md:min-h-[var(--space-320)] ${cardPad}`}
                style={{ ...card, background: 'var(--color-neutral-950)' }}
              >
                <PageHeading style={{ color: 'var(--color-neutral-0)', textWrap: 'balance' }}>
                  {v.title}
                </PageHeading>
              </div>
              <div
                className={`flex min-w-0 flex-col ${cardPad}`}
                style={{
                  ...card,
                  background: 'var(--color-neutral-white)',
                  border: 'var(--border-hairline) solid var(--color-neutral-200)',
                }}
              >
                <FormatTags format={v.format} />
                {facts.length ? (
                  <dl
                    className="flex flex-col"
                    style={{ margin: 'var(--space-24) 0 var(--space-32)', padding: 0 }}
                  >
                    {facts.map(([dt, dd], i) => (
                      <div
                        key={dt}
                        className="flex items-baseline justify-between"
                        style={{
                          gap: 'var(--space-16)',
                          padding: 'var(--space-16) 0',
                          borderTop: 'var(--border-hairline) solid var(--color-neutral-200)',
                          borderBottom:
                            i === facts.length - 1
                              ? 'var(--border-hairline) solid var(--color-neutral-200)'
                              : undefined,
                        }}
                      >
                        <dt className="text-14" style={{ color: 'var(--color-neutral-500)' }}>
                          {dt}
                        </dt>
                        <dd
                          className="text-16 font-semibold"
                          style={{ margin: 0, textAlign: 'right' }}
                        >
                          {dd}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <div className="mt-auto">
                  <ScrollToButton targetId={FORM_ID}>{t.apply}</ScrollToButton>
                </div>
              </div>
            </div>
          </Container>
        </Section>

        {/* -------------------------------------------------------- description */}
        {sections.length ? (
          <Section aria-label={v.title}>
            <Container>
              <div className="flex flex-col gap-[var(--space-64)] lg:gap-[var(--space-80)]">
                {sections.map((s) => (
                  <div
                    key={s.id ?? s.title}
                    className="grid grid-cols-1 gap-[var(--space-16)] lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-[var(--space-48)]"
                  >
                    <ProseHeading>{s.title}</ProseHeading>
                    <ul
                      className="flex flex-col"
                      style={{ margin: 0, padding: 0, listStyle: 'none', gap: 'var(--space-12)' }}
                    >
                      {itemLines(s.items).map((it) => (
                        <li
                          key={it}
                          className="flex items-baseline text-16 wide:text-18"
                          style={{ gap: 'var(--space-12)', textWrap: 'pretty' }}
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
                          {it}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Container>
          </Section>
        ) : null}

        {/* --------------------------------------------------------------- form */}
        <Section band aria-label={t.apply}>
          <Container id={FORM_ID} style={{ scrollMarginTop: 'var(--space-24)' }}>
            <div className="grid grid-cols-[minmax(0,40rem)] justify-center gap-[var(--space-32)] md:gap-[var(--space-48)]">
              <SectionHeading className="text-center" style={{ textWrap: 'balance' }}>
                {t.apply}
              </SectionHeading>
              <VacancyForm
                vacancy={v.slug ?? slug}
                policyHref={`${prefix}/policy`}
                t={t}
                errorText={dict.leads.error}
              />
            </div>
          </Container>
        </Section>
      </main>
      <Footer locale={locale} />
    </>
  )
}
