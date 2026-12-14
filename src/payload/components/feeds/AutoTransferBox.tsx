'use client'

import { Button } from '@payloadcms/ui'
import { useState } from 'react'

import { errorStyle, HowItWorks, mutedStyle, Section } from './ui'

/**
 * «Автопередача в KeyCRM» (batch 26, 26.3): whether the site CREATES new
 * products in KeyCRM by itself. Off by default; only an admin switches it.
 * Linking a product KeyCRM already has (same article) works either way; old
 * products are not affected.
 */
export function AutoTransferBox(props: {
  on: boolean
  changedAt: string | null
  isAdmin: boolean
}) {
  const [on, setOn] = useState(props.on)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = async () => {
    const next = !on
    if (
      !window.confirm(
        next
          ? 'Увімкнути автопередачу? Сайт сам створюватиме в KeyCRM опубліковані нові товари, яких там немає.'
          : 'Вимкнути автопередачу? Нові товари в KeyCRM більше не створюватимуться сайтом; зв’язок за артикулом працює далі.',
      )
    )
      return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/globals/feeds/auto-transfer', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ on: next }),
      })
      if (!res.ok) throw new Error(String(res.status))
      setOn(next)
    } catch {
      setError('Не вдалося змінити.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Автопередача в KeyCRM">
      <p style={{ margin: 0 }}>
        Зараз: <strong>{on ? 'увімкнена' : 'вимкнена'}</strong>
        {props.changedAt
          ? ` (змінено ${new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }).format(new Date(props.changedAt))})`
          : ''}
        .
      </p>
      <HowItWorks>
        <p style={mutedStyle}>
          Увімкнена — сайт сам створює в KeyCRM опубліковані нові товари, яких там немає. Вимкнена —
          не створює; товар, який уже є в KeyCRM з тим самим артикулом, сайт пов’язує в будь-якому
          разі й відкриває, коли там є залишок. Старих товарів перемикач не стосується.
        </p>
      </HowItWorks>
      {props.isAdmin ? (
        <div>
          <Button
            size="small"
            buttonStyle="secondary"
            disabled={busy}
            onClick={() => void toggle()}
          >
            {on ? 'Вимкнути' : 'Увімкнути'}
          </Button>
        </div>
      ) : (
        <p style={mutedStyle}>Змінює лише адміністратор.</p>
      )}
      {error ? <p style={errorStyle}>{error}</p> : null}
    </Section>
  )
}
