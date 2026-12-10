import { STATUS_GROUPS, type StatusGroup } from './status'

/**
 * Assembling the page numbers from aggregated rows (stage 7). The database
 * returns per-group / per-entity sums; these functions only shape them.
 */

export type GroupTotals = { group: StatusGroup; orders: number; amount: number; qty: number }

export type StatusRow = Record<StatusGroup, { orders: number; amount: number }>

export type Kpis = {
  sales: number
  orders: number
  items: number
  /** null when there are no completed orders. */
  avgCheck: number | null
}

export type KpiCompare = {
  [K in keyof Kpis]: { current: Kpis[K]; previous: Kpis[K]; change: number | null }
}

/**
 * Percent change, rounded to 0.1. `null` («—» on the page, not 0 %) when the
 * comparison value is missing or zero.
 */
export function pctChange(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || previous === 0) return null
  return Math.round(((current - previous) / previous) * 1000) / 10
}

export function statusRow(groups: GroupTotals[]): StatusRow {
  const row = Object.fromEntries(
    STATUS_GROUPS.map((g) => [g, { orders: 0, amount: 0 }]),
  ) as StatusRow
  for (const g of groups) {
    row[g.group].orders += g.orders
    row[g.group].amount += g.amount
  }
  return row
}

/** KPIs = completed orders only (a sale = «Виконано»). */
export function kpis(groups: GroupTotals[]): Kpis {
  const done = groups.filter((g) => g.group === 'completed')
  const sales = done.reduce((s, g) => s + g.amount, 0)
  const orders = done.reduce((s, g) => s + g.orders, 0)
  const items = done.reduce((s, g) => s + g.qty, 0)
  return {
    sales,
    orders,
    items,
    avgCheck: orders ? Math.round((sales / orders) * 100) / 100 : null,
  }
}

export function compareKpis(current: Kpis, previous: Kpis): KpiCompare {
  const out = {} as Record<
    keyof Kpis,
    { current: number | null; previous: number | null; change: number | null }
  >
  for (const k of Object.keys(current) as (keyof Kpis)[]) {
    out[k] = {
      current: current[k],
      previous: previous[k],
      change: pctChange(current[k], previous[k]),
    }
  }
  return out as KpiCompare
}

/** Top `n` rows by amount (ties: more items first, then name). */
export function top<T extends { amount: number; qty: number; name: string }>(
  rows: T[],
  n = 10,
): T[] {
  return [...rows]
    .sort((a, b) => b.amount - a.amount || b.qty - a.qty || a.name.localeCompare(b.name, 'uk'))
    .slice(0, n)
}
