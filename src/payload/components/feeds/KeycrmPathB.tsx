'use client'

import { Button } from '@payloadcms/ui'
import { useCallback, useEffect, useState } from 'react'

import type { CheckKind, CheckResult, CheckView } from '@/lib/keycrm/checks'
import { fileExportState, type LatestFileExport } from '@/lib/rules/keycrm-file'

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
 * (staff, daily block «Нові товари → KeyCRM») and «Звірити з KeyCRM» /
 * «Прив'язати знайдені» (admin only, «Службове») — STAGE_FEEDS_SIMPLE. A click
 * queues a task for the worker; the page polls its state once (`useKeycrmChecks`
 * in the page, shared by both parts). Every button is off while any task is
 * queued or running (and the server refuses a second one).
 */

type Batch = { id: number; createdAt: string; count: number }
type Poll = { checks: CheckView[]; batches: Batch[]; fileExport: LatestFileExport | null }

const when = (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso))

const API = '/api/product-import/keycrm'

export function useKeycrmChecks() {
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

export type KeycrmChecks = ReturnType<typeof useKeycrmChecks>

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

/** Shared start logic of a task button; `busy`/`error` are per section. */
function useStart(checks: KeycrmChecks, batch: string) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const start = async (kind: CheckKind) => {
    if (busy || checks.running) return
    setBusy(true)
    setError(null)
    const err = await queue(kind, kind === 'link' ? null : batch ? Number(batch) : null)
    if (err) setError(err)
    await checks.reload()
    setBusy(false)
  }
  return { start, error, setError, off: busy || checks.running }
}

/** Daily step «Нові товари → KeyCRM»: the file «Не пов'язані з KeyCRM» (staff). */
export function KeycrmNewFile({ checks, title }: { checks: KeycrmChecks; title: string }) {
  const { data, running } = checks
  const [batch, setBatch] = useState<string>('')
  const { start, error, setError, off } = useStart(checks, batch)
  const [note, setNote] = useState<string | null>(null)
  const file = data?.checks.find((c) => c.kind === 'file')
  // The button only while the route would give the file (same rule); the clock
  // ticks so an hour-old file turns stale without a reload.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [])
  const fresh = fileExportState(data?.fileExport, file?.result?.exportId, now) === 'fresh'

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

  return (
    <Section title={title}>
      <p style={{ margin: 0 }}>
        Нові опубліковані товари, яких точно немає в KeyCRM, — файлом для імпорту товарів у KeyCRM.
      </p>
      <Steps
        items={[
          'Натисніть «Сформувати файл» — сайт звірить товари з KeyCRM.',
          'Натисніть «Завантажити файл».',
          'У KeyCRM: «Імпорт товарів із файлу», «Оновлювати існуючі» — вимкнено.',
          'Далі сайт сам протягом 10 хвилин пов’яже товари, запише залишок і відкриє їх на сайті.',
        ]}
      />
      <p style={warnStyle}>
        Для KeyCRM завантажуйте тільки свіжий файл, старий повторно не імпортуйте.
      </p>
      <HowItWorks>
        <p style={mutedStyle}>
          Перед файлом сайт читає KeyCRM за артикулами нових товарів. Знайдені однозначно —
          пов’язуються одразу; розбіжності — у списку «Не передано в KeyCRM» на сторінці імпорту;
          товари, які не вдалося перевірити, у файл не потрапляють. Чернетки й товари «на перевірці»
          у файл не потрапляють. Залишків у файлі немає: початковий залишок сайт записує в KeyCRM
          сам, один раз, коли знайде створену файлом картку.
        </p>
      </HowItWorks>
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
          onClick={() => {
            setNote(null)
            void start('file')
          }}
        >
          {running && file && (file.state === 'queued' || file.state === 'running')
            ? 'Звіряю…'
            : 'Сформувати файл'}
        </Button>
      </div>
      {file ? <Status c={file} /> : null}
      {file?.state === 'done' && file.result ? (
        file.result.exportId ? (
          fresh ? (
            <div>
              <Button buttonStyle="secondary" size="small" onClick={() => void download()}>
                Завантажити файл ({file.result.exportCount})
              </Button>
            </div>
          ) : (
            <p style={mutedStyle}>Файл застарів — натисніть «Сформувати файл».</p>
          )
        ) : (
          <p style={mutedStyle}>Немає товарів для файлу.</p>
        )
      ) : null}
      {note ? <p style={mutedStyle}>{note}</p> : null}
      {error ? <p style={errorStyle}>{error}</p> : null}
    </Section>
  )
}

/** «Звірка з KeyCRM» (admin only, «Службове»): «Звірити з KeyCRM» / «Прив’язати знайдені». */
export function KeycrmCheckBox({ checks }: { checks: KeycrmChecks }) {
  const { start, error, off } = useStart(checks, '')
  const last = (k: CheckKind) => checks.data?.checks.find((c) => c.kind === k)
  return (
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
      {error ? <p style={errorStyle}>{error}</p> : null}
    </Section>
  )
}
