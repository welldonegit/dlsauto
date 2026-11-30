import { ReviewsSection } from '@/components/reviews/ReviewsSection'
import { getReviewsForProduct } from '@/lib/data'

/**
 * "Відгуки покупців" on the product page (DLSProduct imports DLSReviews). Shows
 * this product's published reviews with the average over them; hidden entirely
 * when the product has no published reviews (DEV_CONTEXT §4). Async server
 * component — renders the shared `ReviewsSection`.
 */
export async function ProductReviews({ productId }: { productId: number }) {
  const { reviews, average, count } = await getReviewsForProduct(productId)
  return <ReviewsSection reviews={reviews} average={average} count={count} />
}
