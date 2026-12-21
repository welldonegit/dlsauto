import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Breadcrumbs } from '@/components/layout/Breadcrumbs'
import { Footer } from '@/components/layout/Footer'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { JsonLd } from '@/components/seo/JsonLd'
import { Button } from '@/components/ui/Button'
import { DiamondIcon } from '@/components/ui/icons'
import { MediaImage } from '@/components/ui/MediaImage'
import { PageHeading, SectionHeading } from '@/components/ui/SectionHeading'
import { Container, Section } from '@/components/ui/layout'
import { ScrollToButton } from '@/components/vacancies/ScrollToButton'
import { VacancyCard } from '@/components/vacancies/VacancyCard'
import { isLocale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { getSeo, getVacancies, getVacanciesPage } from '@/lib/data'
import { breadcrumbJsonLd } from '@/lib/meta'
import { pageMetadata } from '@/lib/seo/page-metadata'
import { clamp, pageMeta } from '@/lib/seo/templates'

/**
 * «Вакансії» (STAGE_VACANCIES). Composition from the export
 * (docs/design-export/DLSAuto-Вакансії): first screen (photo with crumbs
 * and H1 + intro plate with a scroll button), «Чому з нами працюють» band, the
 * open vacancies (or the empty state). Look from the design system (owner 08.12).
 * Texts and photos — global `vacanciesPage`; vacancies — collection `vacancies`.
 */

const LIST_ID = 'open-vacancies'

const card = {
  boxSizing: 'border-box' as const,
  background: 'var(--color-neutral-white)',
  border: 'var(--border-hairline) solid var(--color-neutral-200)',
  borderRadius: 'var(--radius-lg)',
}
const cardPad = 'px-[var(--space-16)] py-[var(--space-24)] md:p-[var(--space-32)]'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}
  const [page, seo] = await Promise.all([getVacanciesPage(locale), getSeo(locale)])
  const dict = getDictionary(locale).vacancies
  // Title — the export's «Вакансії — DLSAuto»; description — the intro text,
  // else the static-page template (8b).
  const intro = page.intro?.replace(/\s+/g, ' ').trim()
  return pageMetadata({
    locale,
    path: '/vacancies',
    title: dict.metaTitle,
    description: intro ? clamp(intro, 155) : pageMeta(seo, { title: dict.title }).description,
  })
}

export default async function VacanciesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()

  const [page, vacancies] = await Promise.all([getVacanciesPage(locale), getVacancies(locale)])
  const dict = getDictionary(locale)
  const t = dict.vacancies
  const prefix = locale === 'uk' ? '' : '/ru'
  const homeHref = prefix || '/'
  const reasons = page.reasons ?? []

  const crumbs = breadcrumbJsonLd([
    { name: dict.common.home, path: homeHref },
    { name: t.title, path: `${prefix}/vacancies` },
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
        <Section padTop="header" aria-label={t.title}>
          <Container>
            <div
              className="grid grid-cols-1 items-stretch lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
              style={{ gap: 'var(--space-24)' }}
            >
              <div
                className="relative flex h-[var(--space-320)] min-w-0 flex-col justify-between overflow-hidden p-[var(--space-16)] md:h-[max(var(--space-320),50vh)] md:p-[var(--space-32)]"
                style={{
                  isolation: 'isolate',
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--color-neutral-900)',
                }}
              >
                <MediaImage
                  media={page.heroImage}
                  size="gallery"
                  sizes="(min-width: 1024px) 66vw, 100vw"
                  priority
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(180deg, color-mix(in srgb, var(--color-neutral-950) 55%, transparent) 0%, transparent 28%, transparent 50%, color-mix(in srgb, var(--color-neutral-950) 80%, transparent) 100%)',
                  }}
                />
                <div className="relative">
                  <Breadcrumbs
                    locale={locale}
                    onDark
                    items={[{ label: dict.common.home, href: homeHref }, { label: t.title }]}
                  />
                </div>
                <PageHeading
                  className="relative"
                  style={{ color: 'var(--color-neutral-0)', textWrap: 'balance' }}
                >
                  {page.heading || t.title}
                </PageHeading>
              </div>
              <div
                className={`flex min-w-0 flex-col justify-between ${cardPad}`}
                style={{ ...card, gap: 'var(--space-32)' }}
              >
                {page.intro ? (
                  <p
                    className="text-14 md:text-16 wide:text-18"
                    style={{ margin: 0, textWrap: 'pretty' }}
                  >
                    {page.intro}
                  </p>
                ) : null}
                <ScrollToButton targetId={LIST_ID}>{t.showOpen}</ScrollToButton>
              </div>
            </div>
          </Container>
        </Section>

        {/* ---------------------------------------------- чому з нами працюють */}
        {page.whyHeading || reasons.length ? (
          <Section band aria-label={page.whyHeading ?? undefined}>
            <Container>
              {page.whyHeading ? <SectionHeading>{page.whyHeading}</SectionHeading> : null}
              <div className="mt-[var(--space-24)] grid grid-cols-1 gap-[var(--space-16)] md:mt-[var(--space-32)] md:grid-cols-2 md:gap-[var(--space-24)] lg:grid-cols-3">
                {page.whyImage ? (
                  <div
                    className="relative min-h-[var(--space-240)] min-w-0 overflow-hidden lg:min-h-[var(--space-200)]"
                    style={{
                      borderRadius: 'var(--radius-lg)',
                      background: 'var(--color-neutral-200)',
                    }}
                  >
                    <MediaImage
                      media={page.whyImage}
                      sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
                    />
                  </div>
                ) : null}
                {reasons.map((r, i) => {
                  const dark = i === reasons.length - 1
                  return (
                    <div
                      key={r.id ?? r.title}
                      className={`flex min-w-0 flex-col lg:min-h-[var(--space-200)] ${cardPad}`}
                      style={{
                        ...card,
                        gap: 'var(--space-12)',
                        ...(dark
                          ? {
                              background: 'var(--color-neutral-950)',
                              borderColor: 'var(--color-neutral-950)',
                            }
                          : null),
                      }}
                    >
                      <DiamondIcon
                        size="40"
                        onDark={dark}
                        style={{ marginBottom: 'var(--space-24)' }}
                      />
                      <h3
                        className="text-18 font-semibold md:text-20"
                        style={{
                          margin: 0,
                          letterSpacing: '-0.01em',
                          color: dark ? 'var(--color-neutral-0)' : undefined,
                        }}
                      >
                        {r.title}
                      </h3>
                      {r.text ? (
                        <p
                          className="text-16"
                          style={{
                            margin: 0,
                            color: dark ? 'var(--color-neutral-400)' : 'var(--color-neutral-600)',
                            textWrap: 'pretty',
                          }}
                        >
                          {r.text}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </Container>
          </Section>
        ) : null}

        {/* -------------------------------------------------- відкриті вакансії */}
        <Section aria-label={page.listHeading ?? t.title}>
          <Container id={LIST_ID} style={{ scrollMarginTop: 'var(--space-24)' }}>
            {page.listHeading ? <SectionHeading>{page.listHeading}</SectionHeading> : null}
            {vacancies.length ? (
              <div className="mt-[var(--space-24)] grid grid-cols-1 gap-[var(--space-16)] md:mt-[var(--space-32)] md:grid-cols-2 md:gap-[var(--space-24)] lg:grid-cols-3">
                {vacancies.map((v) => (
                  <VacancyCard
                    key={v.id}
                    title={v.title}
                    direction={v.direction}
                    format={v.format}
                    experience={v.experience}
                    salary={v.salary}
                    href={`${prefix}/vacancies/${v.slug}`}
                    labels={{
                      experience: t.experience,
                      salary: t.salary,
                      more: t.more,
                      moreAria: t.moreAria.replace('{title}', v.title),
                    }}
                  />
                ))}
              </div>
            ) : (
              <div
                className="mt-[var(--space-24)] flex flex-col items-stretch justify-between px-[var(--space-16)] py-[var(--space-24)] md:mt-[var(--space-32)] md:p-[var(--space-48)] lg:flex-row lg:items-center"
                style={{ ...card, gap: 'var(--space-24)' }}
              >
                {page.emptyText ? (
                  <p
                    className="text-14 md:text-16 wide:text-18"
                    style={{ margin: 0, maxWidth: '40rem', textWrap: 'pretty' }}
                  >
                    {page.emptyText}
                  </p>
                ) : null}
                <div className="shrink-0">
                  <Button variant="primary" size="lg" fullWidth href={`${prefix}/contacts`}>
                    {t.leaveContacts}
                  </Button>
                </div>
              </div>
            )}
          </Container>
        </Section>
      </main>
      <Footer locale={locale} />
    </>
  )
}
