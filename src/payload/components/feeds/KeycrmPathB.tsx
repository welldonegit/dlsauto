'use client'

import { Button } from '@payloadcms/ui'
import { useCallback, useEffect, useState } from 'react'

import type { CheckKind, CheckResult, CheckView } from '@/lib/keycrm/checks'

import {
  errorStyle,
  filenameFrom,
  HowItWorks,
  mutedStyle,
  saveBlob,
  Section,
  Steps,
  warnStyle,
} from './ui'

/**
 * Path Б on the «Фіди» page (batch 26.4): the file «Не пов'язані з KeyCRM»
 * (staff) and «Звірити з KeyCRM» / «Прив'язати знайдені» (admin only). A click
 * queues a task for the worker; the page polls its state. Every button is off
 * while any task is queued or running (and the server refuses a second one).
 */

type Batch = { id: number; createdAt: string; count: number }
type Poll = { checks: CheckView[]; batches: Batch[] }

const when = (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso))

const API = '/api/product-import/keycrm'

function useChecks() {
  const [data, setData] = useState<Poll | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}/checks`, { credentials: 'include', cache: 'no-store' })
      if (res.ok) setData((await res.json()) as Poll)
    } catch {
      /* the next poll retries */
    }
  }, [])
  const running = data?.checks.some((c) => c.state === 'queued' || c.state === 'running') ?? false
  useEffect(() => {
    const first = setTimeout(() => void load(), 0)
    const t = setInterval(() => void load(), running ? 2_000 : 15_000)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [load, running])
  return { data, running, reload: load }
}

async function queue(kind: CheckKind, batch: number | null): Promise<string | null> {
  const res = await fetch(`${API}/checks`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, batch }),
  })
  if (res.ok) return null
  const json = (await res.json().catch(() => ({}))) as { error?: string }
  return json.error ?? 'Не вдалося запустити.'
}

function List({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null
  return (
    <details>
      <summary style={{ cursor: 'pointer' }}>
        {label}: {items.length}
      </summary>
      <p style={{ ...mutedStyle, wordBreak: 'break-word' }}>{items.join(', ')}</p>
    </details>
  )
}

function Groups({ r }: { r: CheckResult }) {
  const mism = r.mismatches.map((m) => `${m.sku} — ${m.text}`)
  return (
    <div style={{ display: 'grid', gap: '.25rem' }}>
      <p style={mutedStyle}>Перевірено товарів: {r.total}.</p>
      <List label={r.kind === 'check' ? 'Пов’язано' : 'Пов’язано зараз'} items={r.linked} />
      <List label="Знайдено, можна прив’язати" items={r.found} />
      <List label="Відкрито на сайті" items={r.opened} />
      <List label="Записано початковий залишок" items={r.stockWritten} />
      {mism.length ? (
        <details open>
          <summary style={{ ...warnStyle, cursor: 'pointer' }}>Розбіжності: {mism.length}</summary>
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {mism.map((m) => (
              <li key={m} style={mutedStyle}>
                {m}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <List label="Залишок на ручній перевірці" items={r.manualCheck} />
      <List label="Немає в KeyCRM" items={r.missing} />
      {r.unverified.length ? (
        <p style={warnStyle}>
          Не перевірено (KeyCRM відповів не повністю): {r.unverified.join(', ')}. Ці товари не
          зв’язуються й не потрапляють у файл — повторіть пізніше.
        </p>
      ) : null}
    </div>
  )
}

function Status({ c }: { c: CheckView | undefined }) {
  if (!c) return null
  if (c.state === 'queued' || c.state === 'running')
    return <p style={mutedStyle}>Виконується… (почато {when(c.createdAt)})</p>
  if (c.state === 'failed') return <p style={errorStyle}>{c.error ?? 'Не вдалося.'}</p>
  return (
    <>
      <p style={mutedStyle}>
        Останній запуск: {when(c.finishedAt ?? c.createdAt)}
        {c.authorName ? `, ${c.authorName}` : ''}
        {c.batch ? `, партія №${c.batch}` : ''}.
      </p>
      {c.result ? <Groups r={c.result} /> : null}
    </>
  )
}

export function KeycrmPathB({
  isAdmin,
  autoTransferOn,
}: {
  isAdmin: boolean
  autoTransferOn: boolean
}) {
  const { data, running, reload } = useChecks()
  const [batch, setBatch] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const last = (k: CheckKind) => data?.checks.find((c) => c.kind === k)
  const file = last('file')

  const start = async (kind: CheckKind) => {
    if (busy || running) return
    setBusy(true)
    setError(null)
    setNote(null)
    const err = await queue(kind, kind === 'link' ? null : batch ? Number(batch) : null)
    if (err) setError(err)
    await reload()
    setBusy(false)
  }

  const download = async () => {
    if (!file?.result?.exportId) return
    setError(null)
    setNote(null)
    try {
      const res = await fetch(`${API}/file?export=${file.result.exportId}`, {
        credentials: 'include',
      })
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(json.error ?? 'Не вдалося завантажити файл.')
      }
      saveBlob(await res.blob(), filenameFrom(res, 'keycrm-ne-poviazani.xlsx'))
      setNote(`Файл завантажено: ${res.headers.get('X-Rows') ?? '?'} товарів.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося завантажити файл.')
    }
  }

  const off = busy || running
  return (
    <>
      <Section title="3. Не пов’язані з KeyCRM">
        <p style={{ margin: 0 }}>
          Нові опубліковані товари, яких точно немає в KeyCRM, — файлом для імпорту товарів у
          KeyCRM.
        </p>
        <Steps
          items={[
            'За потреби оберіть партію імпорту й натисніть «Сформувати файл» — сайт спершу звірить товари з KeyCRM.',
            'Завантажте файл і імпортуйте його в KeyCRM («Імпорт товарів із файлу», «Оновлювати існуючі» — вимкнено).',
            'Сайт сам пов’яже товари протягом 10 хвилин і запише початковий залишок. Щоб не чекати, адміністратор натискає «Прив’язати знайдені».',
          ]}
        />
        <p style={warnStyle}>
          Для KeyCRM завантажуйте тільки свіжий файл, старий повторно не імпортуйте.
        </p>
        <HowItWorks>
          <p style={mutedStyle}>
            Перед файлом сайт читає KeyCRM за артикулами нових товарів. Знайдені однозначно —
            пов’язуються одразу; розбіжності — у списку «Не передано в KeyCRM» на сторінці імпорту;
            товари, які не вдалося перевірити, у файл не потрапляють. Чернетки й товари «на
            перевірці» у файл не потрапляють. Залишків у файлі немає: початковий залишок сайт
            записує в KeyCRM сам, один раз, коли знайде створену файлом картку.
          </p>
        </HowItWorks>
        {autoTransferOn ? (
          <p style={warnStyle}>Поки ввімкнена автопередача, файл не видається.</p>
        ) : (
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
              Партія
              <select value={batch} onChange={(e) => setBatch(e.target.value)} disabled={off}>
                <option value="">усі</option>
                {(data?.batches ?? []).map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    №{b.id} від {when(b.createdAt)} ({b.count})
                  </option>
                ))}
              </select>
            </label>
            <Button
              buttonStyle="primary"
              size="small"
              disabled={off}
              onClick={() => void start('file')}
            >
              {running && file && (file.state === 'queued' || file.state === 'running')
                ? 'Звіряю…'
                : 'Сформувати файл'}
            </Button>
          </div>
        )}
        {file ? <Status c={file} /> : null}
        {file?.state === 'done' && file.result ? (
          file.result.exportId ? (
            <div>
              <Button buttonStyle="secondary" size="small" onClick={() => void download()}>
                Завантажити файл ({file.result.exportCount})
              </Button>
            </div>
          ) : (
            <p style={mutedStyle}>Немає товарів для файлу.</p>
          )
        ) : null}
        {note ? <p style={mutedStyle}>{note}</p> : null}
      </Section>

      {isAdmin ? (
        <Section title="Звірка з KeyCRM">
          <p style={{ margin: 0 }}>
            Нові товари сайту проти KeyCRM — за артикулами. «Звірити» нічого не змінює; «Прив’язати
            знайдені» пов’язує лише однозначні збіги й бере залишок із KeyCRM.
          </p>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            <Button
              buttonStyle="secondary"
              size="small"
              disabled={off}
              onClick={() => void start('check')}
            >
              Звірити з KeyCRM
            </Button>
            <Button
              buttonStyle="secondary"
              size="small"
              disabled={off}
              onClick={() => void start('link')}
            >
              Прив’язати знайдені
            </Button>
          </div>
          {last('check') ? (
            <details open={last('check')?.state !== 'done' || !last('link')}>
              <summary style={{ cursor: 'pointer' }}>Звірити з KeyCRM</summary>
              <Status c={last('check')} />
            </details>
          ) : null}
          {last('link') ? (
            <details open>
              <summary style={{ cursor: 'pointer' }}>Прив’язати знайдені</summary>
              <Status c={last('link')} />
            </details>
          ) : null}
        </Section>
      ) : null}
      {error ? <p style={errorStyle}>{error}</p> : null}
    </>
  )
}
