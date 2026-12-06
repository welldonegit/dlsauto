'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'

import { CALLBACK_EVENT } from '@/lib/callback'

/**
 * Global «Замовити дзвінок» outlet. Mounted once in the layout; listens for the
 * `openCallback` window event, lazy-loads the dialog (out of the first-load
 * bundle) and keeps it mounted after the first open so the close animation plays.
 */

const CallbackDialog = dynamic(() => import('./CallbackDialog').then((m) => m.CallbackDialog), {
  ssr: false,
})

export function CallbackHost({ policyHref, hours }: { policyHref: string; hours?: string }) {
  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onOpen = () => {
      setMounted(true)
      setOpen(true)
    }
    window.addEventListener(CALLBACK_EVENT, onOpen)
    return () => window.removeEventListener(CALLBACK_EVENT, onOpen)
  }, [])

  const close = useCallback(() => setOpen(false), [])

  if (!mounted) return null
  return <CallbackDialog open={open} onClose={close} policyHref={policyHref} hours={hours} />
}
