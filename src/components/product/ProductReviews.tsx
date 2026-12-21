import { ReviewsSection } from '@/components/reviews/ReviewsSection'
import type { Locale } from '@/i18n/config'
import { getReviewsForProduct } from '@/lib/data'

/**
 * "Відгуки покупців" on the product page (DLSProduct imports DLSReviews). Shows
 * this product's published reviews with the average over them; with none —
 * only the heading and «Залишити відгук» (owner 10.12, STAGE_FORMS_24B). The
 * review left here is tied to the product. Async server component — renders
 * the shared `ReviewsSection`.
 */
export async function ProductReviews({ productId, locale }: { productId: number; locale: Locale }) {
  const { reviews, average, count } = await getReviewsForProduct(productId)
  return (
    <ReviewsSection
      reviews={reviews}
      average={average}
      count={count}
      productId={productId}
      locale={locale}
      emptyWithButton
    />
  )
}
