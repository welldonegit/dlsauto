'use client'

import { Button, Link } from '@payloadcms/ui'
import { usePathname, useRouter } from 'next/navigation'
import { useState, type CSSProperties, type ReactNode } from 'react'

import type { KpiCompare } from '@/lib/analytics/metrics'
import { PERIOD_LABEL, PERIOD_PRESETS, type PeriodPreset } from '@/lib/analytics/period'
import type { AnalyticsReport, ModelRow, NamedRow, ProductRow } from '@/lib/analytics/queries'
import { STATUS_GROUP_LABEL, STATUS_GROUPS } from '@/lib/analytics/status'

import { cardStyle, mutedStyle } from '../feeds/ui'
import { count, DataTable, money, type Col } from './DataTable'

/**
 * «Аналітика» page body (stage 7): period → four KPIs with change → status row
 * → leaders 2 × 2 → tables with tabs. Admin theme only, uk texts.
 */

const KPI_LABEL: Record<keyof KpiCompare, string> = {
  sales: 'Сума продажів',
  orders: 'Замовлень',
  items: 'Товарів продано',
  avgCheck: 'Середній чек',
}
const KPI_MONEY: Record<keyof KpiCompare, boolean> = {
  sales: true,
  orders: false,
  items: false,
  avgCheck: true,
}

const grid = (min: string): CSSProperties => ({
  display: 'grid',
  gap: '1rem',
  gridTemplateColumns: `repeat(auto-fit, minmax(${min}, 1fr))`,
})

function Change({ value }: { value: number | null }) {
  if (value == null) return <span style={mutedStyle}>—</span>
  const color =
    value > 0
      ? 'var(--theme-success-500)'
      : value < 0
        ? 'var(--theme-error-500)'
        : 'var(--theme-elevation-600)'
  return (
    <span style={{ color, fontWeight: 600 }}>
      {value > 0 ? '+' : ''}
      {value.toLocaleString('uk-UA')} %
    </span>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: 'grid', gap: '1rem' }}>
      <h2 style={{ margin: 0 }}>{title}</h2>
      {children}
    </section>
  )
}

const TABS = [
  { key: 'products', label: 'Товари' },
  { key: 'categories', label: 'Категорії' },
  { key: 'vehicles', label: 'Марки та моделі' },
] as const

export function AnalyticsClient({
  report,
  preset,
  currentLabel,
  previousLabel,
  customFrom,
  customTo,
  adminRoute,
}: {
  report: AnalyticsReport
  preset: PeriodPreset
  currentLabel: string
  previousLabel: string
  customFrom: string
  customTo: string
  adminRoute: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [from, setFrom] = useState(customFrom)
  const [to, setTo] = useState(customTo)
  const [showCustom, setShowCustom] = useState(preset === 'custom')
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('products')

  const go = (p: PeriodPreset, range?: { from: string; to: string }) => {
    const qs = new URLSearchParams({ period: p, ...(range ?? {}) })
    router.push(`${pathname}?${qs.toString()}`)
  }

  const productLink = (r: ProductRow) =>
    r.id == null ? (
      r.name
    ) : (
      <Link href={`${adminRoute}/collections/products/${r.id}`} prefetch={false}>
        {r.name}
      </Link>
    )

  const sold = <T extends { qty: number; amount: number; orders: number }>(): Col<T>[] => [
    {
      key: 'qty',
      label: 'Продано, шт.',
      value: (r) => r.qty,
      render: (r) => count(r.qty),
      numeric: true,
    },
    {
      key: 'amount',
      label: 'Сума',
      value: (r) => r.amount,
      render: (r) => money(r.amount),
      numeric: true,
    },
    {
      key: 'orders',
      label: 'Замовлень',
      value: (r) => r.orders,
      render: (r) => count(r.orders),
      numeric: true,
    },
  ]
  const leaderCols = <T extends { qty: number; amount: number; name: string }>(
    label: string,
    render?: (r: T) => ReactNode,
  ): Col<T>[] => [
    { key: 'name', label, value: (r) => r.name, render },
    { key: 'qty', label: 'Шт.', value: (r) => r.qty, render: (r) => count(r.qty), numeric: true },
    {
      key: 'amount',
      label: 'Сума',
      value: (r) => r.amount,
      render: (r) => money(r.amount),
      numeric: true,
    },
  ]

  const productCols: Col<ProductRow>[] = [
    { key: 'name', label: 'Товар', value: (r) => r.name, render: productLink },
    { key: 'sku', label: 'Артикул', value: (r) => r.sku },
    ...sold<ProductRow>(),
    { key: 'category', label: 'Категорія', value: (r) => r.category },
  ]
  const categoryCols: Col<NamedRow>[] = [
    { key: 'name', label: 'Категорія', value: (r) => r.name },
    ...sold<NamedRow>(),
  ]
  const brandCols: Col<NamedRow>[] = [
    { key: 'name', label: 'Марка', value: (r) => r.name },
    ...sold<NamedRow>(),
  ]
  const modelCols: Col<ModelRow>[] = [
    { key: 'name', label: 'Модель', value: (r) => r.name },
    { key: 'brand', label: 'Марка', value: (r) => r.brand },
    ...sold<ModelRow>(),
  ]
  const bySales = { key: 'amount', dir: 'desc' as const }

  return (
    <div style={{ display: 'grid', gap: '2.5rem', paddingBottom: '3rem' }}>
      {/* header + period */}
      <section style={{ display: 'grid', gap: '1rem' }}>
        <h1 style={{ margin: 0 }}>Аналітика</h1>
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
          {PERIOD_PRESETS.map((p) => (
            <Button
              key={p}
              buttonStyle={
                (p === 'custom' ? showCustom : p === preset && !showCustom)
                  ? 'primary'
                  : 'secondary'
              }
              size="small"
              margin={false}
              onClick={() => (p === 'custom' ? setShowCustom(true) : (setShowCustom(false), go(p)))}
            >
              {PERIOD_LABEL[p]}
            </Button>
          ))}
        </div>
        {showCustom ? (
          <form
            style={{ display: 'flex', gap: '.75rem', alignItems: 'end', flexWrap: 'wrap' }}
            onSubmit={(e) => {
              e.preventDefault()
              if (from && to) go('custom', { from, to })
            }}
          >
            <label style={{ display: 'grid', gap: '.25rem' }}>
              <span style={mutedStyle}>З</span>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
            </label>
            <label style={{ display: 'grid', gap: '.25rem' }}>
              <span style={mutedStyle}>По</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} required />
            </label>
            <Button type="submit" buttonStyle="primary" size="small" margin={false}>
              Показати
            </Button>
          </form>
        ) : null}
        <p style={mutedStyle}>
          {currentLabel} · порівняння з тим самим періодом минулого року ({previousLabel})
        </p>
      </section>

      {/* KPIs */}
      <section style={{ display: 'grid', gap: '.75rem' }}>
        <div style={grid('12rem')}>
          {(Object.keys(KPI_LABEL) as (keyof KpiCompare)[]).map((k) => {
            const v = report.kpis[k]
            const show = (n: number | null) =>
              n == null ? '—' : KPI_MONEY[k] ? money(n) : count(n)
            return (
              <div key={k} style={cardStyle}>
                <span style={mutedStyle}>{KPI_LABEL[k]}</span>
                <strong style={{ fontSize: '1.75rem', lineHeight: 1.2 }}>{show(v.current)}</strong>
                <span style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                  <Change value={v.change} />
                  <span style={mutedStyle}>минулого року: {show(v.previous)}</span>
                </span>
              </div>
            )
          })}
        </div>
        <p style={mutedStyle}>
          Продаж = замовлення з сайту зі статусом «Виконано» в KeyCRM. Цифри останніх днів ростуть,
          коли менеджери закривають замовлення.
        </p>
      </section>

      {/* status row */}
      <Block title="Замовлення за статусами">
        <div style={grid('10rem')}>
          {STATUS_GROUPS.map((g) => (
            <div key={g} style={cardStyle}>
              <span style={mutedStyle}>{STATUS_GROUP_LABEL[g]}</span>
              <strong style={{ fontSize: '1.25rem' }}>{count(report.status[g].orders)}</strong>
              <span style={mutedStyle}>{money(report.status[g].amount)}</span>
            </div>
          ))}
        </div>
      </Block>

      {/* leaders 2 × 2 */}
      <Block title="Лідери продажів (топ-10)">
        <div
          style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
        >
          <div style={cardStyle}>
            <h3 style={{ margin: 0 }}>Категорії</h3>
            <DataTable
              compact
              rows={report.leaders.categories}
              cols={leaderCols<NamedRow>('Категорія')}
            />
          </div>
          <div style={cardStyle}>
            <h3 style={{ margin: 0 }}>Товари</h3>
            <DataTable
              compact
              rows={report.leaders.products}
              cols={leaderCols<ProductRow>('Товар', productLink)}
            />
          </div>
          <div style={cardStyle}>
            <h3 style={{ margin: 0 }}>Марки</h3>
            <DataTable compact rows={report.leaders.brands} cols={leaderCols<NamedRow>('Марка')} />
          </div>
          <div style={cardStyle}>
            <h3 style={{ margin: 0 }}>Моделі</h3>
            <DataTable compact rows={report.leaders.models} cols={leaderCols<ModelRow>('Модель')} />
          </div>
        </div>
      </Block>

      {/* tables */}
      <Block title="Таблиці">
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }} role="tablist">
          {TABS.map((t) => (
            <Button
              key={t.key}
              buttonStyle={tab === t.key ? 'primary' : 'secondary'}
              size="small"
              margin={false}
              onClick={() => setTab(t.key)}
              extraButtonProps={{ role: 'tab', 'aria-selected': tab === t.key }}
            >
              {t.label}
            </Button>
          ))}
        </div>
        {tab === 'products' ? (
          <DataTable
            rows={report.products}
            cols={productCols}
            initialSort={bySales}
            fileName="tovary"
          />
        ) : null}
        {tab === 'categories' ? (
          <DataTable
            rows={report.categories}
            cols={categoryCols}
            initialSort={bySales}
            fileName="katehorii"
          />
        ) : null}
        {tab === 'vehicles' ? (
          <div style={{ display: 'grid', gap: '2rem' }}>
            <div style={{ display: 'grid', gap: '.75rem' }}>
              <h3 style={{ margin: 0 }}>Марки</h3>
              <DataTable
                rows={report.brands}
                cols={brandCols}
                initialSort={bySales}
                fileName="marky"
              />
            </div>
            <div style={{ display: 'grid', gap: '.75rem' }}>
              <h3 style={{ margin: 0 }}>Моделі</h3>
              <DataTable
                rows={report.models}
                cols={modelCols}
                initialSort={bySales}
                fileName="modeli"
              />
            </div>
          </div>
        ) : null}
      </Block>
    </div>
  )
}
