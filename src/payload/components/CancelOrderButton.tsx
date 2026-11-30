'use client'

import { Button, useDocumentInfo } from '@payloadcms/ui'
import { useState } from 'react'

/**
 * «Скасувати замовлення» admin action (owner 30.11). A UI field on the order edit
 * view: posts to the collection endpoint `/api/orders/:id/cancel`, which returns
 * the reserved parts to sale and sets status «скасовано» (manager+). Idempotent —
 * a second press does nothing. The rest of the order stays read-only.
 */
export function CancelOrderButton() {
  const info = useDocumentInfo() as {
    id?: string | number
    savedDocumentData?: { status?: string }
  }
  const [busy, setBusy] = useState(false)
  if (!info.id) return null // only on an existing order

  const cancelled = info.savedDocumentData?.status === 'скасовано'

  const onClick = async () => {
    if (cancelled || busy) return
    if (!window.confirm('Скасувати замовлення? Зарезервовані товари повернуться у продаж.')) return
    setBusy(true)
    try {
      const res = await fetch(`/api/orders/${info.id}/cancel`, {
        method: 'POST',
        credentials: 'include',
      })
      if (res.ok) window.location.reload()
      else window.alert('Не вдалося скасувати замовлення')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ marginTop: '1rem' }}>
      <Button buttonStyle="secondary" disabled={cancelled || busy} onClick={onClick}>
        {cancelled ? 'Замовлення скасовано' : 'Скасувати замовлення'}
      </Button>
    </div>
  )
}
