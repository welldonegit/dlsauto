import { ReviewsSection } from '@/components/reviews/ReviewsSection'
import { getReviews } from '@/lib/data'

import type { BlockComponentProps } from './BlockRenderer'

/**
 * "Відгуки покупців" (DLSReviews export) — the home block. Published site reviews
 * with the computed average; the shared presentational section (`ReviewsSection`)
 * renders the cards, the same one the product page uses. Async server component.
 */
export async function ReviewsBlock({ heading, limit }: BlockComponentProps<'reviewsBlock'>) {
  const { reviews, average, count } = await getReviews(limit ?? 8)
  return (
    <ReviewsSection
      heading={heading ?? 'Відгуки покупців'}
      ariaLabel={heading ?? 'Відгуки'}
      reviews={reviews}
      average={average}
      count={count}
    />
  )
}
