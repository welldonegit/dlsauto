'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'

import type { Locale } from '@/i18n/config'
import { REVIEW_DIALOG_EVENT, type ReviewDialogDetail } from '@/lib/review-dialog'

/**
 * Global «Залишити відгук» outlet (STAGE_FORMS_24B). Mounted once in the layout;
 * listens for the `openReviewDialog` window event, lazy-loads the dialog (out of
 * the first-load bundle) and keeps it mounted after the first open so the close
 * animation plays — the CallbackHost pattern.
 */
const ReviewDialog = dynamic(() => import('./ReviewDialog').then((m) => m.ReviewDialog), {
  ssr: false,
})

export function ReviewDialogHost({ locale, policyHref }: { locale: Locale; policyHref: string }) {
  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [productId, setProductId] = useState<number | undefined>(undefined)

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<ReviewDialogDetail | undefined>).detail
      setProductId(typeof d?.productId === 'number' ? d.productId : undefined)
      setMounted(true)
      setOpen(true)
    }
    window.addEventListener(REVIEW_DIALOG_EVENT, onOpen)
    return () => window.removeEventListener(REVIEW_DIALOG_EVENT, onOpen)
  }, [])

  const close = useCallback(() => setOpen(false), [])

  if (!mounted) return null
  return (
    <ReviewDialog
      productId={productId}
      open={open}
      onClose={close}
      locale={locale}
      policyHref={policyHref}
    />
  )
}
