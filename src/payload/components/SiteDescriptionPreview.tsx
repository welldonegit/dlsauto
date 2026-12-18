'use client'

import { useDocumentInfo } from '@payloadcms/ui'
import { useEffect, useState } from 'react'

/**
 * «Опис на сайті» — read-only preview of the auto «Опис» paragraph the site
 * builds from the product data (owner 03.12, commit 2). A UI field on the
 * product edit view: fetches the server-built uk text from the collection
 * endpoint `/api/products/:id/site-description` and shows it. The text is not
 * edited here — it comes from the data and the shared template (Налаштування →
 * SEO-шаблони → «Опис товару (авто)»).
 */
export function SiteDescriptionPreview() {
  const info = useDocumentInfo() as { id?: string | number }
  const id = info.id
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('loading')

  useEffect(() => {
    if (!id) return
    let alive = true
    fetch(`/api/products/${id}/site-description`, { credentials: 'include' })
      .then((r) => (r.ok ? (r.json() as Promise<{ text?: string }>) : Promise.reject(new Error())))
      .then((d) => {
        if (alive) {
          setText(d.text ?? '')
          setState('idle')
        }
      })
      .catch(() => {
        if (alive) setState('error')
      })
    return () => {
      alive = false
    }
  }, [id])

  return (
    <div className="field-type" style={{ marginBottom: '1.5rem' }}>
      <label className="field-label">Опис на сайті</label>
      <div
        style={{
          padding: '0.75rem 1rem',
          borderRadius: '4px',
          border: '1px solid var(--theme-elevation-150)',
          background: 'var(--theme-elevation-50)',
          lineHeight: 1.5,
          minHeight: '2.5rem',
          whiteSpace: 'pre-wrap',
          color: 'var(--theme-elevation-800)',
        }}
      >
        {!id
          ? 'Збережіть товар, щоб побачити опис.'
          : state === 'loading'
            ? 'Завантаження…'
            : state === 'error'
              ? 'Не вдалося завантажити опис.'
              : text || '—'}
      </div>
      <div className="field-description" style={{ marginTop: '0.4rem' }}>
        Текст збирається автоматично з даних товару та спільного шаблону (Налаштування → SEO-шаблони
        → «Опис товару (авто)»). Тут лише для перегляду, українською.
      </div>
    </div>
  )
}
