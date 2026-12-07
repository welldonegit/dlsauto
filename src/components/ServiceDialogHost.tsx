'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'

import type { Locale } from '@/i18n/config'
import { SERVICE_DIALOG_EVENT, type ServiceVariant, isServiceVariant } from '@/lib/service-dialog'

/**
 * Global service-dialog outlet (STAGE_SERVICE_DIALOGS). Mounted once in the
 * layout; listens for the `openServiceDialog(variant)` window event, lazy-loads
 * the dialog (out of the first-load bundle) and keeps it mounted after the first
 * open so the close animation plays — the CallbackHost pattern.
 */

const ServiceDialog = dynamic(() => import('./ServiceDialog').then((m) => m.ServiceDialog), {
  ssr: false,
})

export function ServiceDialogHost({
  locale,
  policyHref,
  hours,
}: {
  locale: Locale
  policyHref: string
  hours?: string
}) {
  const [variant, setVariant] = useState<ServiceVariant | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onOpen = (e: Event) => {
      const v = (e as CustomEvent<unknown>).detail
      if (!isServiceVariant(v)) return
      setVariant(v)
      setOpen(true)
    }
    window.addEventListener(SERVICE_DIALOG_EVENT, onOpen)
    return () => window.removeEventListener(SERVICE_DIALOG_EVENT, onOpen)
  }, [])

  const close = useCallback(() => setOpen(false), [])

  if (!variant) return null
  return (
    <ServiceDialog
      variant={variant}
      open={open}
      onClose={close}
      locale={locale}
      policyHref={policyHref}
      hours={hours}
    />
  )
}
