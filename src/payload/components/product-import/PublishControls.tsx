'use client'

import { Button, useDocumentInfo } from '@payloadcms/ui'
import { useCallback, useEffect, useState } from 'react'

import type { ProductPublishState } from '@/lib/product-import/publish'

import { errorStyle, mutedStyle, warnStyle } from '../feeds/ui'

/**
 * «Опублікувати» / «Повернути в чернетку» in the product card (batch 26,
 * 26.3). Shown for new products only (not for those made before batch 26):
 * a draft can be published once its photos are processed and the main one is
 * good; a published one waits for KeyCRM, hidden on the site, and may go back
 * to a draft until the site opens it. The card reloads after the action.
 */

const LIFECYCLE_TEXT: Record<string, string> = {
  draft: 'Чернетка — на сайті не показується.',
  awaiting_keycrm:
    'Опубліковано, чекає KeyCRM: на сайті не показується, доки товар не пов’язаний з KeyCRM і там немає залишку.',
  open: 'Відкрито на сайті. Приховати — статусом «Прихований».',
}

export function PublishControls() {
  const { id } = useDocumentInfo()
  const [state, setState] = useState<ProductPublishState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (id == null) return
    let alive = true
    fetch(`/api/product-import/publish?id=${encodeURIComponent(String(id))}`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? (r.json() as Promise<ProductPublishState>) : null))
      .then((d) => {
        if (alive && d) setState(d)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [id, version])

  if (id == null || !state || state.lifecycle === 'legacy') return null

  const act = async (path: string, body: unknown) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/product-import/${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = (await res.json().catch(() => ({}))) as {
        error?: string
        skipped?: { reason: string }[]
        published?: unknown[]
      }
      if (!res.ok) throw new Error(json.error ?? 'Не вдалося виконати дію.')
      if (json.skipped?.length && !json.published?.length)
        throw new Error(json.skipped[0]?.reason ?? 'Не опубліковано.')
      window.location.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося виконати дію.')
      setBusy(false)
      reload()
    }
  }

  return (
    <div style={{ display: 'grid', gap: '.5rem', marginBottom: '1.5rem' }}>
      <strong>Публікація</strong>
      <p style={mutedStyle}>{LIFECYCLE_TEXT[state.lifecycle] ?? state.lifecycle}</p>
      {state.issue ? (
        <p style={warnStyle}>
          Не передано в KeyCRM: {state.issue}
          {state.issueText ? ` — ${state.issueText}` : ''}
        </p>
      ) : null}
      {state.lifecycle === 'draft' ? (
        <>
          {!state.ready && state.reason ? <p style={warnStyle}>{state.reason}</p> : null}
          <div>
            <Button
              size="small"
              disabled={busy || !state.ready}
              onClick={() => act('publish', { ids: [Number(id)] })}
            >
              Опублікувати
            </Button>
          </div>
          <p style={mutedStyle}>Спершу збережіть зміни картки — сторінка перезавантажиться.</p>
        </>
      ) : null}
      {state.lifecycle === 'awaiting_keycrm' ? (
        <div>
          <Button
            size="small"
            buttonStyle="secondary"
            disabled={busy}
            onClick={() => act('unpublish', { id: Number(id) })}
          >
            Повернути в чернетку
          </Button>
        </div>
      ) : null}
      {error ? <p style={errorStyle}>{error}</p> : null}
    </div>
  )
}
