'use client'

import { Button } from '@payloadcms/ui'
import { useMemo, useState, type CSSProperties } from 'react'

import type { PublishResult } from '@/lib/product-import/publish'
import type { PublishingState } from '@/lib/product-import/state'

import { Card, errorStyle, mutedStyle, warnStyle } from '../feeds/ui'

/**
 * Publishing on the «Імпорт товарів» page (batch 26, 26.3): the drafts with
 * their readiness and «Опублікувати вибрані»; the «Не передано в KeyCRM» list.
 * A published product is not on the site yet — it waits until KeyCRM has it
 * with a stock; the site opens it by itself.
 */

const table: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: '.875rem' }
const cell: CSSProperties = {
  textAlign: 'left',
  padding: '.375rem .5rem',
  borderBottom: '1px solid var(--theme-elevation-150)',
  verticalAlign: 'top',
}

const when = (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso))

const productHref = (id: number) => `/admin/collections/products/${id}`

export function PublishingCards({
  state,
  onChanged,
}: {
  state: PublishingState
  onChanged: () => Promise<void>
}) {
  const [picked, setPicked] = useState<Record<number, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PublishResult | null>(null)
  const ready = useMemo(() => state.drafts.filter((d) => d.ready), [state.drafts])
  const chosen = ready.filter((d) => picked[d.id]).map((d) => d.id)
  const allPicked = ready.length > 0 && chosen.length === ready.length
  const [retrying, setRetrying] = useState<Record<number, boolean>>({})
  const [retryNote, setRetryNote] = useState<string | null>(null)

  /** «Повторити» (26.4): takes the «розбіжність» off; the next link or reconcile checks again. */
  const retry = async (id: number, sku: string) => {
    if (retrying[id]) return
    setRetrying((r) => ({ ...r, [id]: true }))
    setRetryNote(null)
    try {
      const res = await fetch('/api/product-import/keycrm/retry', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const json = (await res.json().catch(() => ({}))) as { retried?: boolean; error?: string }
      if (!res.ok) throw new Error(json.error ?? 'Не вдалося.')
      setRetryNote(
        json.retried
          ? `${sku}: причину знято — товар перевірять знову під час наступного зв’язку зі KeyCRM (до 10 хвилин).`
          : `${sku}: причину вже знято.`,
      )
      await onChanged()
    } catch (e) {
      setRetryNote(e instanceof Error ? e.message : 'Не вдалося.')
    } finally {
      setRetrying((r) => ({ ...r, [id]: false }))
    }
  }

  const publish = async () => {
    if (!chosen.length) return
    if (
      !window.confirm(
        `Опублікувати ${chosen.length} товар(и)? На сайті вони з’являться після зв’язку з KeyCRM, коли там буде залишок.`,
      )
    )
      return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/product-import/publish', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: chosen }),
      })
      const json = (await res.json().catch(() => ({}))) as PublishResult & { error?: string }
      if (!res.ok) throw new Error(json.error ?? 'Не вдалося опублікувати.')
      setResult(json)
      setPicked({})
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося опублікувати.')
    } finally {
      setBusy(false)
      await onChanged()
    }
  }

  return (
    <>
      <Card title="Публікація">
        <p style={{ margin: 0 }}>
          Чернетки: імпортовані та створені вручну. Опублікувати можна, коли всі фото товару
          оброблено, а головне — успішно. Опублікований товар на сайті не показується, доки не
          пов’язаний з KeyCRM і там немає залишку; потім сайт відкриває його сам.
        </p>
        <p style={mutedStyle}>
          Автопередача в KeyCRM: {state.autoTransfer ? 'увімкнена' : 'вимкнена'} (перемикач — на
          сторінці «Фіди»). Опубліковано, чекає KeyCRM: {state.awaiting}.
        </p>
        {state.drafts.length ? (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table style={table}>
                <thead>
                  <tr>
                    <th style={cell}>
                      <input
                        type="checkbox"
                        aria-label="Вибрати всі готові"
                        checked={allPicked}
                        disabled={!ready.length || busy}
                        onChange={(e) =>
                          setPicked(
                            e.target.checked
                              ? Object.fromEntries(ready.map((d) => [d.id, true]))
                              : {},
                          )
                        }
                      />
                    </th>
                    <th style={cell}>Артикул</th>
                    <th style={cell}>Назва</th>
                    <th style={cell}>Партія</th>
                    <th style={cell}>Готовність</th>
                  </tr>
                </thead>
                <tbody>
                  {state.drafts.map((d) => (
                    <tr key={d.id}>
                      <td style={cell}>
                        <input
                          type="checkbox"
                          aria-label={`Вибрати ${d.sku}`}
                          checked={!!picked[d.id]}
                          disabled={!d.ready || busy}
                          onChange={(e) => setPicked((p) => ({ ...p, [d.id]: e.target.checked }))}
                        />
                      </td>
                      <td style={cell}>
                        <a href={productHref(d.id)} target="_blank" rel="noreferrer">
                          {d.sku}
                        </a>
                      </td>
                      <td style={cell}>
                        {d.name}
                        {d.review ? <div style={warnStyle}>на перевірці</div> : null}
                      </td>
                      <td style={cell}>{d.batch ? `№${d.batch}` : 'вручну'}</td>
                      <td style={cell}>
                        {d.ready ? 'готово' : <span style={warnStyle}>{d.reason}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <Button disabled={busy || !chosen.length} onClick={() => void publish()}>
                {busy ? 'Публікую…' : `Опублікувати вибрані (${chosen.length})`}
              </Button>
            </div>
          </>
        ) : (
          <p style={mutedStyle}>Чернеток немає.</p>
        )}
        {result ? (
          <div style={mutedStyle}>
            Опубліковано: {result.published.length}.
            {result.skipped.length ? (
              <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {result.skipped.map((s) => (
                  <li key={s.id}>
                    {s.sku || `#${s.id}`}: {s.reason}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {error ? <p style={errorStyle}>{error}</p> : null}
      </Card>

      <Card title="Не передано в KeyCRM">
        <p style={{ margin: 0 }}>
          Опубліковані нові товари, які не відкрилися самі, — з причиною. Товар зникає зі списку
          сам, коли причину усунено (наприклад, у KeyCRM з’явився залишок).
        </p>
        {state.issues.length ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={table}>
              <thead>
                <tr>
                  <th style={cell}>Артикул</th>
                  <th style={cell}>Назва</th>
                  <th style={cell}>Причина</th>
                  <th style={cell}>З</th>
                  <th style={cell} />
                </tr>
              </thead>
              <tbody>
                {state.issues.map((i) => (
                  <tr key={i.id}>
                    <td style={cell}>
                      <a href={productHref(i.id)} target="_blank" rel="noreferrer">
                        {i.sku}
                      </a>
                    </td>
                    <td style={cell}>{i.name}</td>
                    <td style={cell}>
                      {i.label}
                      {i.text ? <div style={mutedStyle}>{i.text}</div> : null}
                    </td>
                    <td style={cell}>{i.since ? when(i.since) : '—'}</td>
                    <td style={cell}>
                      {i.issue === 'mismatch' ? (
                        <Button
                          size="small"
                          buttonStyle="secondary"
                          disabled={retrying[i.id] === true}
                          onClick={() => void retry(i.id, i.sku)}
                        >
                          {retrying[i.id] ? 'Зачекайте…' : 'Повторити'}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={mutedStyle}>Список порожній.</p>
        )}
        {retryNote ? <p style={mutedStyle}>{retryNote}</p> : null}
      </Card>
    </>
  )
}
