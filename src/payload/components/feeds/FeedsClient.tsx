'use client'

import { Button, Gutter } from '@payloadcms/ui'
import { useState } from 'react'

import { FEED_PLATFORM_LABEL, type FeedPlatform } from '@/lib/feeds/platforms'

import { KeycrmCatalogBox } from './KeycrmCatalogBox'
import { KeycrmStocksBox } from './KeycrmStocksBox'
import { PromCodesBox } from './PromCodesBox'
import { Card, mutedStyle, Section, warnStyle } from './ui'

export type PlatformState = { hasKey: boolean; newSince: string | null }

type Props = {
  platforms: Record<FeedPlatform, PlatformState>
  siteUrl: string
  siteIsLocal: boolean
}

/**
 * «Фіди» page body (STAGE_FEEDS_1). Cards per platform. Part 1: KeyCRM (catalog
 * and stock files) and «Заміна кодів Prom» work; the Prom / Google link cards are
 * stubs — only the key («Змінити ключ») and «нові з дати» are stored now.
 */
export function FeedsClient({ platforms, siteUrl, siteIsLocal }: Props) {
  return (
    <Gutter>
      <div style={{ display: 'grid', gap: '1.5rem', padding: '2rem 0 4rem' }}>
        <header style={{ display: 'grid', gap: '.5rem' }}>
          <h1 style={{ margin: 0 }}>Фіди</h1>
          <p style={mutedStyle}>
            Файли й посилання для Prom, KeyCRM і Google Merchant Center. Фід не змінює наявність і
            кількість — їх веде тільки KeyCRM. Адреса сайту: {siteUrl}
          </p>
        </header>

        <div
          style={{
            display: 'grid',
            gap: '1.5rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 28rem), 1fr))',
          }}
        >
          <Card title="KeyCRM">
            {siteIsLocal && (
              <p style={warnStyle}>
                Адреса сайту — localhost або не задана: посилання на фото у файлі каталогу неробочі.
                Завантажувати такий файл у KeyCRM не можна (KeyCRM зберігає посилання, а не файли).
              </p>
            )}
            <KeycrmCatalogBox />
            <KeycrmStocksBox />
            <PlatformKey platform="keycrm" state={platforms.keycrm} />
          </Card>

          <Card title="Заміна кодів Prom">
            <PromCodesBox />
          </Card>

          <Card title="Prom — посилання">
            <p style={mutedStyle}>Буде у наступній частині.</p>
            <PlatformKey platform="prom" state={platforms.prom} />
          </Card>

          <Card title="Google Merchant Center — посилання">
            <p style={mutedStyle}>Буде у наступній частині.</p>
            <PlatformKey platform="google" state={platforms.google} />
          </Card>
        </div>
      </div>
    </Gutter>
  )
}

/** Key status + «Змінити ключ» and the «нові з дати» field of one platform. */
function PlatformKey({ platform, state }: { platform: FeedPlatform; state: PlatformState }) {
  const [hasKey, setHasKey] = useState(state.hasKey)
  const [date, setDate] = useState(state.newSince ? state.newSince.slice(0, 10) : '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const post = async (path: string, body: Record<string, unknown>) => {
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch(`/api/globals/feeds${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform, ...body }),
      })
      return res.ok
    } finally {
      setBusy(false)
    }
  }

  const rotate = async () => {
    if (
      hasKey &&
      !window.confirm(
        `Змінити ключ ${FEED_PLATFORM_LABEL[platform]}? Старе посилання перестане працювати — нове треба буде вставити в кабінет платформи.`,
      )
    )
      return
    const ok = await post('/rotate-key', {})
    if (ok) setHasKey(true)
    setNote(ok ? 'Новий ключ збережено.' : 'Не вдалося змінити ключ.')
  }

  const saveDate = async () => {
    const ok = await post('/new-since', { date })
    setNote(ok ? 'Дату збережено.' : 'Не вдалося зберегти дату.')
  }

  return (
    <Section title="Посилання">
      <p style={mutedStyle}>
        Секретний ключ: {hasKey ? 'задано' : 'не задано'}. Саме посилання — у наступній частині.
      </p>
      <div style={{ display: 'flex', gap: '.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <Button buttonStyle="secondary" size="small" disabled={busy} onClick={rotate}>
          {hasKey ? 'Змінити ключ' : 'Створити ключ'}
        </Button>
      </div>
      <label style={{ display: 'flex', gap: '.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <span>Нові товари з дати</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Button buttonStyle="secondary" size="small" disabled={busy} onClick={saveDate}>
          Зберегти дату
        </Button>
      </label>
      {note && <p style={mutedStyle}>{note}</p>}
    </Section>
  )
}
