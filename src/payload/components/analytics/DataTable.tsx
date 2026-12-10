'use client'

import { Button, Table } from '@payloadcms/ui'
import type { ClientField, Column } from 'payload'
import { useMemo, useState, type ReactNode } from 'react'

import { toCsv } from '@/lib/analytics/csv'

/**
 * Analytics table (stage 7) on Payload's own `Table`: search over the text
 * columns, sort by any column (click the heading; again — reverse), CSV of the
 * rows as filtered and sorted (UTF-8 with BOM). Leaders use it bare
 * (`compact`: no search, sort or export).
 */
export type Col<T> = {
  key: string
  label: string
  /** Sort / search / CSV value. */
  value: (row: T) => string | number
  /** Cell content (default — the formatted value). */
  render?: (row: T) => ReactNode
  numeric?: boolean
}

const fmt = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })
export const money = (n: number) => `${fmt.format(n)} ₴`
export const count = (n: number) => fmt.format(n)

// Payload's Table wants a field per column; ours are display-only.
const FIELD = { type: 'text', name: 'cell' } as unknown as ClientField

export function DataTable<T>({
  rows,
  cols,
  initialSort,
  fileName,
  compact = false,
  empty = 'Немає продажів за період.',
}: {
  rows: T[]
  cols: Col<T>[]
  initialSort?: { key: string; dir: 'asc' | 'desc' }
  fileName?: string
  compact?: boolean
  empty?: string
}) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState(initialSort ?? { key: cols[0]?.key ?? '', dir: 'asc' as const })

  const view = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('uk')
    const filtered = needle
      ? rows.filter((r) =>
          cols.some(
            (c) => !c.numeric && String(c.value(r)).toLocaleLowerCase('uk').includes(needle),
          ),
        )
      : rows
    const col = cols.find((c) => c.key === sort.key)
    if (compact || !col) return filtered
    const sign = sort.dir === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => {
      const x = col.value(a)
      const y = col.value(b)
      return (
        sign *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'uk'))
      )
    })
  }, [rows, cols, q, sort, compact])

  const download = () => {
    const csv = toCsv(
      cols.map((c) => c.label),
      view.map((r) => cols.map((c) => c.value(r))),
    )
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${fileName ?? 'analytics'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const heading = (c: Col<T>) => {
    if (compact) return c.label
    const active = sort.key === c.key
    return (
      <button
        type="button"
        onClick={() =>
          setSort({
            key: c.key,
            dir: active ? (sort.dir === 'asc' ? 'desc' : 'asc') : c.numeric ? 'desc' : 'asc',
          })
        }
        style={{
          all: 'unset',
          cursor: 'pointer',
          fontWeight: active ? 600 : undefined,
          color: active ? 'var(--theme-text)' : undefined,
        }}
      >
        {c.label}
        {active ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
      </button>
    )
  }

  const columns: Column[] = cols.map((c) => ({
    accessor: c.key,
    active: true,
    field: FIELD,
    Heading: heading(c),
    renderedCells: view.map((r, i) => (
      <span key={i} style={c.numeric ? { whiteSpace: 'nowrap' } : undefined}>
        {c.render ? c.render(r) : c.value(r)}
      </span>
    )),
  }))

  return (
    <div style={{ display: 'grid', gap: '.75rem' }}>
      {compact ? null : (
        <div style={{ display: 'flex', gap: '.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="search"
            className="search-filter__input"
            placeholder="Пошук"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{
              flex: '1 1 16rem',
              padding: '.5rem .75rem',
              border: '1px solid var(--theme-elevation-150)',
              borderRadius: 'var(--style-radius-s, .25rem)',
              background: 'var(--theme-input-bg, var(--theme-elevation-0))',
              color: 'var(--theme-text)',
            }}
          />
          <Button buttonStyle="secondary" size="small" margin={false} onClick={download}>
            Завантажити CSV
          </Button>
        </div>
      )}
      {view.length ? (
        <Table columns={columns} data={view as Record<string, unknown>[]} />
      ) : (
        <p style={{ color: 'var(--theme-elevation-500)', margin: 0 }}>
          {rows.length ? 'Нічого не знайдено.' : empty}
        </p>
      )}
    </div>
  )
}
