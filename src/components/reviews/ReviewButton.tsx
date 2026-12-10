'use client'

import type { ReactNode } from 'react'

import { Button } from '@/components/ui/Button'
import { openReviewDialog } from '@/lib/review-dialog'

/**
 * «Залишити відгук» — the existing primary button of the DLSReviews export,
 * now opening the review dialog (STAGE_FORMS_24B). On the product page it ties
 * the review to that product.
 */
export function ReviewButton({ productId, children }: { productId?: number; children: ReactNode }) {
  return (
    <Button
      variant="primary"
      aria-haspopup="dialog"
      onClick={() => openReviewDialog(productId ? { productId } : {})}
    >
      {children}
    </Button>
  )
}
