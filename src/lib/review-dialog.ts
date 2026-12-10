/**
 * «Залишити відгук» opener (STAGE_FORMS_24B). The button under the «Відгуки
 * покупців» section fires `openReviewDialog({ productId })`; the ReviewDialogHost
 * (mounted once in the layout) catches the window event, lazy-loads the dialog
 * and shows it — the «Замовити дзвінок» pattern (`lib/callback`). On the product
 * page the review is tied to that product.
 */
export const REVIEW_DIALOG_EVENT = 'dls:review-dialog'

export type ReviewDialogDetail = { productId?: number }

export function openReviewDialog(detail: ReviewDialogDetail = {}): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<ReviewDialogDetail>(REVIEW_DIALOG_EVENT, { detail }))
}
