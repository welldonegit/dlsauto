'use client'

import type { CSSProperties, ReactNode } from 'react'

/** Small shared pieces of the «Фіди» admin page (admin theme vars, no site tokens). */

export const cardStyle: CSSProperties = {
  padding: '1.25rem 1.5rem',
  border: '1px solid var(--theme-elevation-150)',
  borderRadius: '.5rem',
  background: 'var(--theme-elevation-50)',
  display: 'grid',
  gap: '1rem',
  alignContent: 'start',
}

export const mutedStyle: CSSProperties = { color: 'var(--theme-elevation-600)', margin: 0 }

export const warnStyle: CSSProperties = {
  padding: '.75rem 1rem',
  borderRadius: '.375rem',
  background: 'var(--theme-warning-100)',
  color: 'var(--theme-warning-800)',
  margin: 0,
}

export const errorStyle: CSSProperties = {
  ...warnStyle,
  background: 'var(--theme-error-100)',
  color: 'var(--theme-error-800)',
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={cardStyle}>
      <h3 style={{ margin: 0 }}>{title}</h3>
      {children}
    </section>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: '.75rem',
        paddingTop: '1rem',
        borderTop: '1px solid var(--theme-elevation-150)',
      }}
    >
      <h4 style={{ margin: 0 }}>{title}</h4>
      {children}
    </div>
  )
}

/** Numbered action steps of a card (STAGE_FEEDS_2 §4). */
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol style={{ margin: 0, paddingLeft: '1.25rem', display: 'grid', gap: '.25rem' }}>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ol>
  )
}

/** Details of a card, collapsed under «Як це працює». */
export function HowItWorks({ children }: { children: ReactNode }) {
  return (
    <details>
      <summary style={{ cursor: 'pointer' }}>Як це працює</summary>
      <div style={{ ...mutedStyle, display: 'grid', gap: '.5rem', marginTop: '.5rem' }}>
        {children}
      </div>
    </details>
  )
}

/** A checkbox with its label on one line (the label wraps beside the box, not under it). */
export function CheckboxRow({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label style={{ display: 'flex', gap: '.5rem', alignItems: 'baseline', cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ flex: 'none', width: 'auto', margin: 0 }}
      />
      <span>{children}</span>
    </label>
  )
}

/** Save a Blob as a file in the browser. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Base64 → Blob (the upload tools return the file inline with their summary). */
export function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Filename from a Content-Disposition header, with a fallback. */
export function filenameFrom(res: Response, fallback: string): string {
  const cd = res.headers.get('Content-Disposition') ?? ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  if (star) return decodeURIComponent(star[1])
  const plain = /filename="?([^";]+)"?/i.exec(cd)
  return plain ? plain[1] : fallback
}

/** A list that is collapsed into «N шт.» + details when long. */
export function IdList({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <details>
      <summary>
        {label}: {items.length}
      </summary>
      <p style={{ ...mutedStyle, wordBreak: 'break-word', marginTop: '.5rem' }}>
        {items.join(', ')}
      </p>
    </details>
  )
}

export type MatchSummaryView = {
  rowsTotal: number
  matched: number
  unmatchedPromIds: string[]
  siteNotInFile: string[]
}

/** Summary of a processed Prom export (rows, matched, the two «missing» lists). */
export function MatchSummaryBlock({
  summary,
  extra,
}: {
  summary: MatchSummaryView
  extra?: ReactNode
}) {
  return (
    <div style={{ display: 'grid', gap: '.5rem' }}>
      <p style={{ margin: 0 }}>
        Рядків у файлі: {summary.rowsTotal}. Зіставлено з товарами сайту: {summary.matched}.
      </p>
      {extra}
      <IdList label="Без товару на сайті (promId)" items={summary.unmatchedPromIds} />
      <IdList
        label="Товари сайту, яких немає у вивантаженні (артикул)"
        items={summary.siteNotInFile}
      />
    </div>
  )
}

/**
 * POST a Prom export (plus extra form fields) to an upload tool; returns the
 * parsed reply or throws the server's message.
 */
export async function postExport<T>(
  path: string,
  file: File,
  fields: Record<string, string> = {},
): Promise<{ summary: T; filename: string; file: string }> {
  const form = new FormData()
  form.append('file', file)
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  const res = await fetch(`/api/globals/feeds${path}`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  })
  const body = (await res.json().catch(() => ({}))) as {
    error?: string
    summary?: T
    filename?: string
    file?: string
  }
  if (!res.ok || !body.summary || !body.file) {
    throw new Error(body.error ?? 'Не вдалося обробити файл.')
  }
  return { summary: body.summary, filename: body.filename ?? 'file.xlsx', file: body.file }
}
