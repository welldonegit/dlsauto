'use client'

import { Button, Gutter } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import type { PausedItem } from '@/lib/keycrm/price-pause'

import { Card, errorStyle, mutedStyle, warnStyle } from '../feeds/ui'

const kyiv = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('uk-UA', {
        timeZone: 'Europe/Kyiv',
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(iso))
    : '—'

const money = (n: number) => `${new Intl.NumberFormat('uk-UA').format(n)} ₴`

const cell = { padding: '.375rem .75rem', borderBottom: '1px solid var(--theme-elevation-150)' }

/** The confirmation page: number, list (артикул, було → стало), the button. */
export function PricePauseClient(props: {
  items: PausedItem[]
  foundAt: string | null
  appliedAt: string | null
  appliedCount: number | null
  apiRoute: string
  enabled: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { items } = props

  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`${props.apiRoute}/globals/price-pause/apply`, {
        method: 'POST',
        credentials: 'include',
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const r = (await res.json()) as { applied: number; skipped: number }
      setDone(
        `Застосовано ${r.applied}${r.skipped ? `, пропущено ${r.skipped} (ціна вже така або товар перев’язано)` : ''}.`,
      )
      router.refresh()
    } catch (e) {
      setError(`Не вдалося застосувати: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Gutter>
      <div style={{ display: 'grid', gap: '1.5rem', padding: '2rem 0', maxWidth: '56rem' }}>
        <h1 style={{ margin: 0 }}>Ціни з KeyCRM</h1>
        <p style={mutedStyle}>
          Сайт бере «Вартість» із KeyCRM приблизно раз на 10 хв. Якщо за одне коло змінилося більше
          50 цін, сайт їх не застосовує й чекає підтвердження тут.
        </p>
        {!props.enabled && (
          <p style={warnStyle}>Отримання цін із KeyCRM зараз вимкнене (PRICE_FROM_KEYCRM).</p>
        )}
        <Card
          title={items.length ? `Чекають підтвердження: ${items.length}` : 'Немає змін, що чекають'}
        >
          {items.length > 0 ? (
            <>
              <p style={mutedStyle}>Знайдено: {kyiv(props.foundAt)}</p>
              <div style={{ maxHeight: '28rem', overflow: 'auto' }}>
                <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ ...cell, textAlign: 'left' }}>Артикул</th>
                      <th style={{ ...cell, textAlign: 'right' }}>Було</th>
                      <th style={{ ...cell, textAlign: 'right' }}>Стало</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.productId}>
                        <td style={cell}>{i.sku}</td>
                        <td style={{ ...cell, textAlign: 'right' }}>{money(i.from)}</td>
                        <td style={{ ...cell, textAlign: 'right' }}>{money(i.to)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <Button buttonStyle="primary" disabled={busy} onClick={apply}>
                  {busy ? 'Застосовую…' : 'Застосувати ціни з KeyCRM'}
                </Button>
              </div>
            </>
          ) : (
            <p style={mutedStyle}>
              Останнє підтвердження: {kyiv(props.appliedAt)}
              {props.appliedCount != null ? `, застосовано ${props.appliedCount}` : ''}.
            </p>
          )}
          {done && <p style={mutedStyle}>{done}</p>}
          {error && <p style={errorStyle}>{error}</p>}
        </Card>
      </div>
    </Gutter>
  )
}
