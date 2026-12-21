import { Button } from '@/components/ui/Button'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Stars } from '@/components/ui/Stars'
import { Container, Section } from '@/components/ui/layout'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { pluralWord } from '@/lib/rules/plural'
import type { Media, Review } from '@/payload-types'

import { ReviewPhoto } from '@/components/blocks/ReviewPhoto'

import { ReviewButton } from './ReviewButton'

/**
 * "Відгуки покупців" (DLSReviews export) — the shared presentational section used
 * both on the home page (`ReviewsBlock`, all site reviews) and on the product
 * page (`ProductReviews`, this product's reviews). Published reviews with the
 * computed average and a photo thumbnail (→ lightbox) on reviews that carry one.
 * «Залишити відгук» opens the review dialog (STAGE_FORMS_24B; on the product
 * page the review is tied to the product). With no published reviews and
 * `emptyWithButton` (product page — owner 10.12; the «Відгуки» block of «Головна»
 * and «Про компанію» — owner 14.12) it keeps the heading and the «Залишити
 * відгук» button, without the average and the list; without it, hidden.
 * Server component; the photo thumbnail and the button are client children.
 */

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`
}

export function ReviewsSection({
  heading: headingProp,
  reviews,
  average,
  count,
  ariaLabel,
  productId,
  emptyWithButton = false,
  locale,
}: {
  heading?: string
  locale: Locale
  reviews: Review[]
  average: number
  count: number
  ariaLabel?: string
  /** Product page: the review dialog ties the review to this product. */
  productId?: number
  /** No reviews → heading + «Залишити відгук» only (product page 10.12, page blocks 14.12). */
  emptyWithButton?: boolean
}) {
  const dict = getDictionary(locale)
  const t = dict.reviews
  const heading = headingProp ?? dict.blocks.reviews
  if (!reviews.length) {
    if (!emptyWithButton) return null
    return (
      <Section aria-label={ariaLabel ?? heading}>
        <Container>
          <SectionHeading>{heading}</SectionHeading>
          <div
            className="flex flex-wrap items-center justify-center"
            style={{ marginTop: 'var(--space-48)', gap: 'var(--space-12)' }}
          >
            <ReviewButton productId={productId}>{t.open}</ReviewButton>
          </div>
        </Container>
      </Section>
    )
  }
  const avgLabel = average.toFixed(1).replace('.', ',')

  return (
    <Section aria-label={ariaLabel ?? heading}>
      <Container>
        <div
          className="flex flex-wrap items-start justify-between"
          style={{ gap: 'var(--space-24)' }}
        >
          <SectionHeading>{heading}</SectionHeading>
          <div className="flex items-center" style={{ gap: 'var(--space-12)' }}>
            <span
              className="text-32"
              style={{ lineHeight: 1, fontWeight: 600, letterSpacing: '-0.02em' }}
            >
              {avgLabel}
            </span>
            <div className="flex flex-col" style={{ gap: 'var(--space-4)' }}>
              <Stars
                rating={Math.round(average)}
                size="20"
                label={t.average.replace('{avg}', avgLabel)}
              />
              <span className="text-14" style={{ color: 'var(--color-neutral-600)' }}>
                {t.basedOn
                  .replace('{count}', String(count))
                  .replace('{word}', pluralWord(locale, count, dict.plural.reviews))}
              </span>
            </div>
          </div>
        </div>

        <div
          className="grid grid-cols-1 gap-[var(--space-16)] md:grid-cols-2 wide:grid-cols-3"
          style={{ marginTop: 'var(--space-48)' }}
        >
          {reviews.map((r) => {
            const photo = r.photo && typeof r.photo === 'object' ? (r.photo as Media) : null
            return (
              <article
                key={r.id}
                className="flex flex-col"
                style={{
                  padding: 'var(--space-24)',
                  background: 'var(--color-neutral-white)',
                  border: 'var(--border-hairline) solid var(--color-neutral-200)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <p className="text-14" style={{ margin: 0, fontWeight: 600 }}>
                  {r.author}
                </p>
                <div style={{ marginTop: 'var(--space-8)' }}>
                  <Stars
                    rating={r.rating}
                    size="16"
                    label={t.ratingOf.replace('{n}', String(r.rating))}
                  />
                </div>
                <p
                  className="text-16"
                  style={{
                    margin: 'var(--space-16) 0 0',
                    lineHeight: 1.5,
                    textWrap: 'pretty',
                    display: '-webkit-box',
                    WebkitBoxOrient: 'vertical',
                    WebkitLineClamp: 5,
                    overflow: 'hidden',
                  }}
                >
                  {r.text}
                </p>
                {photo ? <ReviewPhoto photo={photo} /> : null}
                <div style={{ marginTop: 'auto', paddingTop: 'var(--space-24)' }}>
                  <div
                    className="flex flex-wrap items-center justify-between"
                    style={{
                      paddingTop: 'var(--space-16)',
                      borderTop: 'var(--border-hairline) solid var(--color-neutral-200)',
                      gap: 'var(--space-8) var(--space-16)',
                    }}
                  >
                    <span
                      className="flex items-center text-13"
                      style={{ gap: 'var(--space-4)', color: 'var(--color-neutral-600)' }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        style={{
                          width: 'var(--icon-16)',
                          height: 'var(--icon-16)',
                          flexShrink: 0,
                          fill: 'none',
                          stroke: 'var(--color-success)',
                          strokeWidth: 2,
                          strokeLinecap: 'round',
                          strokeLinejoin: 'round',
                        }}
                      >
                        <circle cx="12" cy="12" r="10" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                      {t.verified}
                    </span>
                    <time
                      dateTime={r.createdAt}
                      className="text-13"
                      style={{ color: 'var(--color-neutral-600)' }}
                    >
                      {formatDate(r.createdAt)}
                    </time>
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        {/* actions: «Залишити відгук» → the review dialog; «Усі відгуки» — no page yet */}
        <div
          className="flex flex-wrap items-center justify-center"
          style={{ marginTop: 'var(--space-48)', gap: 'var(--space-12)' }}
        >
          <ReviewButton productId={productId}>{t.open}</ReviewButton>
          <Button variant="secondary" href="#">
            {t.all}
          </Button>
        </div>
      </Container>
    </Section>
  )
}
