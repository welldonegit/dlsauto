import { ReviewsSection } from '@/components/reviews/ReviewsSection'
import { getReviews } from '@/lib/data'

import { getDictionary } from '@/i18n/dictionaries'

import type { BlockComponentProps } from './BlockRenderer'

/**
 * "Відгуки покупців" (DLSReviews export) — the home block. Published site reviews
 * with the computed average; the shared presentational section (`ReviewsSection`)
 * renders the cards, the same one the product page uses. With no published
 * reviews it keeps the heading and «Залишити відгук», as on the product page
 * (client 14.12: the seed reviews are gone, the form stays). Async server component.
 */
export async function ReviewsBlock({
  heading,
  limit,
  locale,
}: BlockComponentProps<'reviewsBlock'>) {
  const t = getDictionary(locale).blocks
  const { reviews, average, count } = await getReviews(limit ?? 8)
  return (
    <ReviewsSection
      heading={heading ?? t.reviews}
      ariaLabel={heading ?? t.reviewsLabel}
      reviews={reviews}
      average={average}
      count={count}
      emptyWithButton
      locale={locale}
    />
  )
}
