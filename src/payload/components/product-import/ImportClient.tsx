'use client'

import { Button } from '@payloadcms/ui'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'

import type { BatchView, ImportState, UploadView } from '@/lib/product-import/state'

import { Card, errorStyle, mutedStyle, warnStyle } from '../feeds/ui'
import { uploadFile, UploadFailed } from './upload'

/**
 * «Імпорт товарів» page (batch 26, session 26.1): download the template, start a
 * batch, upload the table and photo archives in parts (resume after a break or
 * a closed page), see what the server found in them, cancel. Products are not
 * created in this step. The state lives on the server; the page polls it.
 */

type Limits = {
  chunkBytes: number
  headBytes: number
  tableBytes: number
  archiveBytes: number
  archivesPerBatch: number
}

const API = '/api/product-import'

const STATE_LABEL: Record<string, string> = {
  uploading: 'завантажується',
  received: 'отримано, чекає перевірки',
  checking: 'перевіряється…',
  complete: 'перевірено',
  rejected: 'відхилено',
}

const BATCH_LABEL: Record<string, string> = {
  uploading: 'завантаження файлів',
  review: 'перевірка',
  creating: 'створення товарів',
  done: 'завершено',
  cancelled: 'скасовано',
}

const TEMPLATE_LABEL: Record<string, string> = { v4: 'v4', v5: 'v5', site: 'шаблон сайту' }

function size(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} ГБ`
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} МБ`
  return `${Math.max(1, Math.round(n / 1024))} КБ`
}

const when = (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso))

const table: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: '.875rem' }
const cell: CSSProperties = {
  textAlign: 'left',
  padding: '.375rem .5rem',
  borderBottom: '1px solid var(--theme-elevation-150)',
  verticalAlign: 'top',
}

async function post(path: string, body?: unknown): Promise<{ error?: string; id?: number }> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as { error?: string; id?: number }
  if (!res.ok) throw new UploadFailed(json.error ?? 'Не вдалося виконати дію.')
  return json
}

export function ImportClient({
  initial,
  userId,
  isAdmin,
  limits,
}: {
  initial: ImportState
  userId: number
  isAdmin: boolean
  limits: Limits
}) {
  const [state, setState] = useState<ImportState>(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** Uploads running in this tab: id → bytes received. */
  const [live, setLive] = useState<Record<number, number>>({})
  const [running, setRunning] = useState(0)
  const stop = useRef({ stopped: false })
  const resumeFor = useRef<{ id: number; kind: 'table' | 'archive' } | null>(null)
  const resumeInput = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    const res = await fetch(`${API}/state`, { credentials: 'include', cache: 'no-store' })
    if (res.ok) setState((await res.json()) as ImportState)
  }, [])

  const batch = state.batch
  const checking =
    batch?.uploads.some((u) => u.state === 'received' || u.state === 'checking') ||
    (batch != null &&
      batch.uploads.some((u) => u.kind === 'table' && u.state === 'complete') &&
      !batch.analysis?.current)
  useEffect(() => {
    const t = setInterval(() => void refresh(), checking || running ? 2500 : 15000)
    return () => clearInterval(t)
  }, [refresh, checking, running])
  useEffect(
    () => () => {
      stop.current.stopped = true
    },
    [],
  )

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Помилка.')
    } finally {
      setBusy(false)
      await refresh()
    }
  }

  const start = () => act(() => post('/batches'))

  const send = async (
    b: BatchView,
    kind: 'table' | 'archive',
    files: File[],
    resumeId?: number,
  ) => {
    setError(null)
    setRunning((n) => n + files.length)
    stop.current = { stopped: false }
    for (const file of files) {
      try {
        await uploadFile({
          batchId: b.id,
          kind,
          file,
          resumeId,
          limits,
          signal: stop.current,
          onProgress: (id, received) => setLive((l) => ({ ...l, [id]: received })),
        })
      } catch (e) {
        setError(`${file.name}: ${e instanceof Error ? e.message : 'помилка'}`)
      } finally {
        setRunning((n) => n - 1)
        await refresh()
      }
    }
  }

  const pickResume = (u: UploadView) => {
    resumeFor.current = { id: u.id, kind: u.kind }
    if (resumeInput.current) {
      resumeInput.current.accept = u.kind === 'table' ? '.xlsx' : '.zip'
      resumeInput.current.click()
    }
  }

  const remove = (u: UploadView) =>
    act(async () => {
      const res = await fetch(`${API}/uploads/${u.id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const j = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(j.error ?? 'Не вдалося видалити.')
    })

  const cancel = (b: BatchView) => {
    if (!window.confirm('Скасувати імпорт? Завантажені файли буде видалено.')) return
    stop.current.stopped = true
    void act(() => post(`/batches/${b.id}/cancel`))
  }

  return (
    <div style={{ display: 'grid', gap: '1.5rem', paddingBlock: '1.5rem', maxWidth: '72rem' }}>
      <header style={{ display: 'grid', gap: '.5rem' }}>
        <h1 style={{ margin: 0 }}>Імпорт товарів</h1>
        <p style={mutedStyle}>
          Таблиця з товарами й архіви з фото. Спершу завантажте шаблон і заповніть його; таблиці v4
          і v5 теж приймаються.
        </p>
      </header>

      <Card title="Шаблон таблиці">
        <p style={{ margin: 0 }}>
          Шаблон зібрано з актуальних довідників сайту: моделі, категорії, стан, пункти видачі. На
          аркуші «Як заповнювати» — інструкція і приклад архіву з фото.
        </p>
        <div>
          <a className="btn btn--style-secondary btn--size-medium" href={`${API}/template`}>
            Завантажити шаблон
          </a>
        </div>
      </Card>

      {error ? <p style={errorStyle}>{error}</p> : null}

      {!batch ? (
        <Card title="Новий імпорт">
          <p style={{ margin: 0 }}>
            Одночасно може йти лише один імпорт. Почніть його, потім додайте таблицю й архіви.
          </p>
          <div>
            <Button disabled={busy} onClick={() => void start()}>
              Почати імпорт
            </Button>
          </div>
        </Card>
      ) : (
        <BatchCard
          batch={batch}
          busy={busy}
          running={running}
          live={live}
          isAdmin={isAdmin}
          canCancel={isAdmin || batch.authorId === userId}
          limits={limits}
          onSend={(kind, files) => void send(batch, kind, files)}
          onResume={pickResume}
          onRemove={(u) => void remove(u)}
          onCancel={() => cancel(batch)}
          onUnstick={() => void act(() => post(`/batches/${batch.id}/resume`))}
          onRecheck={() => void act(() => post(`/batches/${batch.id}/recheck`))}
        />
      )}

      <input
        ref={resumeInput}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          const r = resumeFor.current
          e.target.value = ''
          if (f && r && batch) void send(batch, r.kind, [f], r.id)
        }}
      />

      {state.history.length ? (
        <Card title="Попередні імпорти">
          <table style={table}>
            <thead>
              <tr>
                <th style={cell}>№</th>
                <th style={cell}>Дата</th>
                <th style={cell}>Автор</th>
                <th style={cell}>Рядків</th>
                <th style={cell}>Стан</th>
              </tr>
            </thead>
            <tbody>
              {state.history.map((h) => (
                <tr key={h.id}>
                  <td style={cell}>{h.id}</td>
                  <td style={cell}>{when(h.createdAt)}</td>
                  <td style={cell}>{h.authorName ?? '—'}</td>
                  <td style={cell}>{h.rows}</td>
                  <td style={cell}>{BATCH_LABEL[h.status] ?? h.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </div>
  )
}

function BatchCard(props: {
  batch: BatchView
  busy: boolean
  running: number
  live: Record<number, number>
  isAdmin: boolean
  canCancel: boolean
  limits: Limits
  onSend: (kind: 'table' | 'archive', files: File[]) => void
  onResume: (u: UploadView) => void
  onRemove: (u: UploadView) => void
  onCancel: () => void
  onUnstick: () => void
  onRecheck: () => void
}) {
  const { batch, live, limits } = props
  const tables = batch.uploads.filter((u) => u.kind === 'table' && u.state !== 'rejected')
  const archives = batch.uploads.filter((u) => u.kind === 'archive' && u.state !== 'rejected')
  const takesFiles = batch.status === 'uploading'
  return (
    <Card title={`Імпорт №${batch.id}`}>
      <p style={mutedStyle}>
        Почато {when(batch.createdAt)}
        {batch.authorName ? `, ${batch.authorName}` : ''}. Стан: {BATCH_LABEL[batch.status]}. Товари
        на цьому кроці не створюються — лише перевірка.
      </p>
      {batch.stale ? (
        <div style={{ ...warnStyle, display: 'grid', gap: '.5rem' }}>
          <span>Імпорт завис: понад годину без дій.</span>
          {props.isAdmin ? (
            <span style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
              <Button size="small" disabled={props.busy} onClick={props.onUnstick}>
                Продовжити
              </Button>
              <Button
                size="small"
                buttonStyle="secondary"
                disabled={props.busy}
                onClick={props.onCancel}
              >
                Скасувати
              </Button>
            </span>
          ) : (
            <span>Продовжити або скасувати може адміністратор.</span>
          )}
        </div>
      ) : null}

      {takesFiles ? (
        <div style={{ display: 'grid', gap: '.75rem' }}>
          <FilePicker
            label="Таблиця (.xlsx)"
            hint={`До ${size(limits.tableBytes)}.`}
            accept=".xlsx"
            disabled={tables.length > 0 || props.busy}
            onFiles={(f) => props.onSend('table', f.slice(0, 1))}
          />
          <FilePicker
            label="Архіви з фото (.zip)"
            hint={`До ${limits.archivesPerBatch} архівів, кожен до ${size(limits.archiveBytes)}.`}
            accept=".zip"
            multiple
            disabled={archives.length >= limits.archivesPerBatch || props.busy}
            onFiles={(f) => props.onSend('archive', f)}
          />
        </div>
      ) : null}

      {batch.uploads.length ? (
        <div style={{ display: 'grid', gap: '.75rem' }}>
          {batch.uploads.map((u) => (
            <UploadRow
              key={u.id}
              u={u}
              received={Math.max(live[u.id] ?? 0, u.receivedBytes)}
              inTab={live[u.id] != null && props.running > 0}
              takesFiles={takesFiles}
              onResume={() => props.onResume(u)}
              onRemove={() => props.onRemove(u)}
            />
          ))}
        </div>
      ) : null}

      {batch.rows.length ? (
        batch.analysis ? (
          <Report batch={batch} busy={props.busy} onRecheck={props.onRecheck} />
        ) : (
          <RowsTable batch={batch} />
        )
      ) : null}

      {props.canCancel && !batch.stale ? (
        <div>
          <Button buttonStyle="secondary" disabled={props.busy} onClick={props.onCancel}>
            Скасувати імпорт
          </Button>
        </div>
      ) : null}
    </Card>
  )
}

function FilePicker(props: {
  label: string
  hint: string
  accept: string
  multiple?: boolean
  disabled: boolean
  onFiles: (files: File[]) => void
}) {
  return (
    <label style={{ display: 'grid', gap: '.25rem' }}>
      <strong>{props.label}</strong>
      <input
        type="file"
        accept={props.accept}
        multiple={props.multiple}
        disabled={props.disabled}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) props.onFiles(files)
        }}
      />
      <span style={mutedStyle}>{props.hint}</span>
    </label>
  )
}

function UploadRow(props: {
  u: UploadView
  received: number
  inTab: boolean
  takesFiles: boolean
  onResume: () => void
  onRemove: () => void
}) {
  const { u } = props
  const pct = Math.floor((props.received / u.size) * 100)
  const stuck = u.state === 'uploading' && !props.inTab
  return (
    <div
      style={{
        display: 'grid',
        gap: '.375rem',
        padding: '.75rem 1rem',
        border: '1px solid var(--theme-elevation-150)',
        borderRadius: '.375rem',
      }}
    >
      <div style={{ display: 'flex', gap: '.75rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
        <strong>{u.kind === 'table' ? 'Таблиця' : 'Архів'}</strong>
        <span>{u.fileName}</span>
        <span style={mutedStyle}>{size(u.size)}</span>
        <span>— {STATE_LABEL[u.state] ?? u.state}</span>
      </div>
      {u.state === 'uploading' ? (
        <>
          <progress max={100} value={pct} style={{ width: '100%' }} />
          <span style={mutedStyle}>
            {size(props.received)} з {size(u.size)} ({pct}%)
          </span>
        </>
      ) : null}
      {stuck ? (
        <p style={warnStyle}>
          Завантаження перервано. Натисніть «Продовжити» і виберіть той самий файл — завантаження
          піде з місця обриву.
        </p>
      ) : null}
      {u.rejectReason ? <p style={errorStyle}>{u.rejectReason}</p> : null}
      {u.table ? (
        <p style={{ margin: 0 }}>
          Шаблон: {TEMPLATE_LABEL[u.table.template ?? ''] ?? '—'}. Аркуші з рядками:{' '}
          {u.table.sheets
            .filter((s) => s.rows > 0)
            .map((s) => `${s.name} (${s.rows})`)
            .join(', ') || 'немає'}
          .
        </p>
      ) : null}
      {u.archive ? <ArchiveSummary a={u.archive} /> : null}
      {props.takesFiles && u.state !== 'checking' ? (
        <div style={{ display: 'flex', gap: '.5rem' }}>
          {stuck ? (
            <Button size="small" onClick={props.onResume}>
              Продовжити
            </Button>
          ) : null}
          {!props.inTab ? (
            <Button size="small" buttonStyle="secondary" onClick={props.onRemove}>
              Видалити
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function ArchiveSummary({ a }: { a: NonNullable<UploadView['archive']> }) {
  const problems = a.folders.filter((f) => f.heic || f.other)
  return (
    <div style={{ display: 'grid', gap: '.375rem' }}>
      <span>
        Папок з фото: {a.folders.length}
        {a.wrapper ? ` (усередині папки «${a.wrapper}»)` : ''}.
        {a.skipped ? ` Пропущено службових файлів: ${a.skipped}.` : ''}
      </span>
      {a.cp866 ? (
        <span style={mutedStyle}>Імена файлів у кодуванні Windows — прочитано.</span>
      ) : null}
      {a.rootFiles ? (
        <span style={warnStyle}>
          Файлів поза папками: {a.rootFiles} — вони не належать жодній деталі.
        </span>
      ) : null}
      {a.clashes.length ? (
        <span style={warnStyle}>
          Папки з однаковою назвою (різняться лише регістром чи пробілами): {a.clashes.join(', ')}.
        </span>
      ) : null}
      {problems.length ? (
        <span style={warnStyle}>
          Не фото JPEG/PNG/WebP:{' '}
          {problems
            .map(
              (f) =>
                `${f.name} (${f.heic ? `HEIC ${f.heic}` : ''}${f.other ? ` інше ${f.other}` : ''})`,
            )
            .join(', ')}
          . HEIC з iPhone — експортуйте в JPEG.
        </span>
      ) : null}
      <details>
        <summary style={{ cursor: 'pointer' }}>Папки</summary>
        <table style={table}>
          <thead>
            <tr>
              <th style={cell}>Папка</th>
              <th style={cell}>Фото</th>
              <th style={cell}>Дефекти</th>
            </tr>
          </thead>
          <tbody>
            {a.folders.map((f) => (
              <tr key={f.name}>
                <td style={cell}>{f.name}</td>
                <td style={cell}>{f.photos}</td>
                <td style={cell}>{f.defects || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

function RowsTable({ batch }: { batch: BatchView }) {
  return (
    <details open={batch.rows.length <= 100}>
      <summary style={{ cursor: 'pointer' }}>
        Рядки таблиці: {batch.rows.length} (лише прочитано, без перевірки)
      </summary>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={cell}>Аркуш</th>
              <th style={cell}>Рядок</th>
              <th style={cell}>Артикул</th>
              <th style={cell}>Папка з фото</th>
              <th style={cell}>Фото знайдено</th>
              <th style={cell}>Назва</th>
              <th style={cell}>Авто</th>
              <th style={cell}>Ціна</th>
            </tr>
          </thead>
          <tbody>
            {batch.rows.map((r) => (
              <tr key={`${r.sheet}:${r.rowNumber}`}>
                <td style={cell}>{r.sheet}</td>
                <td style={cell}>{r.rowNumber}</td>
                <td style={cell}>{r.sku || '—'}</td>
                <td style={cell}>{r.folder || '—'}</td>
                <td style={cell}>{r.photos == null ? '—' : r.photos}</td>
                <td style={cell}>{r.name}</td>
                <td style={cell}>{r.model}</td>
                <td style={cell}>{r.price}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

const KIND_LABEL = { new: 'новий', update: 'оновлення' } as const

function Msgs({ items, style }: { items: { text: string }[]; style: CSSProperties }) {
  if (!items.length) return null
  return (
    <ul style={{ ...style, margin: 0, paddingLeft: '1.1rem' }}>
      {items.map((m, i) => (
        <li key={i}>{m.text}</li>
      ))}
    </ul>
  )
}

/**
 * The batch check (26.2a): totals, archive notes, and per row — what will
 * happen, errors (the row is not created), warnings, «поточне → нове».
 */
function Report(props: { batch: BatchView; busy: boolean; onRecheck: () => void }) {
  const { batch } = props
  const [filter, setFilter] = useState<'all' | 'errors' | 'warnings'>('all')
  const a = batch.analysis
  if (!a) return null
  const c = a.counts
  const rows = batch.rows.filter((r) => {
    if (filter === 'errors') return (r.check?.errors.length ?? 0) > 0
    if (filter === 'warnings') return !r.check?.errors.length && (r.check?.warnings.length ?? 0) > 0
    return true
  })
  return (
    <div style={{ display: 'grid', gap: '.75rem' }}>
      <h3 style={{ margin: 0 }}>Перевірка таблиці</h3>
      {!a.current ? <p style={warnStyle}>Файли партії змінилися — перевіряється заново…</p> : null}
      <p style={{ margin: 0 }}>
        Рядків: {c.rows}. Нових товарів: {c.new - c.newErrors}
        {c.newErrors ? `, з помилками ${c.newErrors} (не створюються)` : ''}
        {c.review ? `; на перевірку ${c.review}` : ''}
        {c.similar ? `; схожі на імпортовані — ${c.similar} (окреме підтвердження)` : ''}. Оновлень:{' '}
        {c.update - c.updateErrors - c.unchanged}
        {c.unchanged ? `, без змін ${c.unchanged} (пропускаються)` : ''}
        {c.updateErrors ? `, з помилками ${c.updateErrors}` : ''}.
        {c.skipped ? ` Порожніх рядків пропущено: ${c.skipped}.` : ''}
      </p>
      <p style={mutedStyle}>
        Перевірено {when(a.at)}. Створення чернеток і застосування оновлень — наступний крок.
      </p>
      {batch.archiveNotes.length ? (
        <Msgs
          items={batch.archiveNotes.map((n) => ({
            text: n.fileName ? `${n.fileName}: ${n.text}` : n.text,
          }))}
          style={warnStyle}
        />
      ) : null}
      <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        {(
          [
            ['all', 'Усі'],
            ['errors', 'З помилками'],
            ['warnings', 'З попередженнями'],
          ] as const
        ).map(([k, label]) => (
          <Button
            key={k}
            size="small"
            buttonStyle={filter === k ? 'primary' : 'secondary'}
            onClick={() => setFilter(k)}
          >
            {label}
          </Button>
        ))}
        <Button
          size="small"
          buttonStyle="secondary"
          disabled={props.busy}
          onClick={props.onRecheck}
        >
          Перевірити ще раз
        </Button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={cell}>Рядок</th>
              <th style={cell}>Що буде</th>
              <th style={cell}>Назва</th>
              <th style={cell}>Тип · сторона</th>
              <th style={cell}>Фото</th>
              <th style={cell}>Перевірка</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const ch = r.check
              return (
                <tr key={`${r.sheet}:${r.rowNumber}`}>
                  <td style={cell}>
                    {r.sheet}
                    <br />
                    <span style={mutedStyle}>№ {r.rowNumber}</span>
                  </td>
                  <td style={cell}>
                    {!ch
                      ? '…'
                      : ch.kind === 'skip'
                        ? 'пропуск'
                        : ch.errors.length
                          ? 'помилка'
                          : ch.kind === 'update'
                            ? ch.diff?.length
                              ? `оновлення ${r.sku}`
                              : `без змін ${r.sku}`
                            : KIND_LABEL.new}
                    {ch?.review && !ch.errors.length ? (
                      <div style={mutedStyle}>на перевірку</div>
                    ) : null}
                  </td>
                  <td style={cell}>
                    {r.name || '—'}
                    <div style={mutedStyle}>
                      {[r.model, r.price && `${r.price} грн`].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td style={cell}>
                    {ch?.kind === 'new'
                      ? [ch.type ?? '?', ch.position].filter(Boolean).join(' · ')
                      : '—'}
                  </td>
                  <td style={cell}>
                    {ch?.kind === 'new' && r.photos != null ? (
                      <>
                        {r.photos}
                        {ch.defects ? ` + дефекти ${ch.defects}` : ''}
                        {ch.mainPhoto ? (
                          <div style={mutedStyle}>головне: {ch.mainPhoto}</div>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td style={{ ...cell, minWidth: '18rem' }}>
                    {ch ? (
                      <div style={{ display: 'grid', gap: '.25rem' }}>
                        <Msgs items={ch.errors} style={errorStyle} />
                        <Msgs items={ch.warnings} style={warnStyle} />
                        <Msgs items={ch.notes} style={mutedStyle} />
                        {ch.diff?.length ? (
                          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                            {ch.diff.map((d) => (
                              <li key={d.field}>
                                {d.label}: <s>{d.from}</s> → <b>{d.to}</b>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {!ch.errors.length && !ch.warnings.length && !ch.diff?.length ? 'OK' : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
