import {
  compareKpis,
  kpis,
  statusRow,
  top,
  type GroupTotals,
  type KpiCompare,
  type StatusRow,
} from './metrics'
import type { Period } from './period'
import { SITE_ORDER_SQL, STATUS_GROUP_SQL, type StatusGroup } from './status'

/**
 * Aggregate SQL of the «Аналітика» page (stage 7). Everything is summed in
 * Postgres — no order is loaded into memory. Read-only. Category, brand and
 * model are taken from the product as it is TODAY (the order stores only the
 * product, price and qty): a renumbering or a model change rewrites past
 * analytics. Names — uk.
 */

export type Queryable = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
}

/** Site orders of [$1, $2) with their status group, and their lines. */
export const BASE_CTE = `
WITH o AS (
  SELECT o.id, ${STATUS_GROUP_SQL} AS grp
  FROM orders o
  WHERE ${SITE_ORDER_SQL} AND o.created_at >= $1 AND o.created_at < $2
),
l AS (
  SELECT o.id AS order_id, o.grp, i.product_id,
         coalesce(i.qty, 1) AS qty,
         coalesce(i.price, 0) * coalesce(i.qty, 1) AS amount
  FROM o JOIN orders_items i ON i._parent_id = o.id
)`

export const GROUP_TOTALS_SQL = `${BASE_CTE}
SELECT o.grp AS grp, count(*)::int AS orders,
       coalesce(sum(a.amount), 0)::float8 AS amount, coalesce(sum(a.qty), 0)::float8 AS qty
FROM o LEFT JOIN (
  SELECT order_id, sum(amount) AS amount, sum(qty) AS qty FROM l GROUP BY order_id
) a ON a.order_id = o.id
GROUP BY o.grp`

const SOLD = `sum(l.qty)::float8 AS qty, sum(l.amount)::float8 AS amount, count(DISTINCT l.order_id)::int AS orders`
const JOIN_PRODUCT = `LEFT JOIN products p ON p.id = l.product_id`
const DONE = `WHERE l.grp = 'completed'`

export const PRODUCTS_SQL = `${BASE_CTE}
SELECT l.product_id AS id, pl.name AS name, p.sku AS sku, cl.name AS category, ${SOLD}
FROM l ${JOIN_PRODUCT}
LEFT JOIN products_locales pl ON pl._parent_id = p.id AND pl._locale = 'uk'
LEFT JOIN categories_locales cl ON cl._parent_id = p.category_id AND cl._locale = 'uk'
${DONE}
GROUP BY l.product_id, pl.name, p.sku, cl.name`

export const CATEGORIES_SQL = `${BASE_CTE}
SELECT p.category_id AS id, cl.name AS name, ${SOLD}
FROM l ${JOIN_PRODUCT}
LEFT JOIN categories_locales cl ON cl._parent_id = p.category_id AND cl._locale = 'uk'
${DONE}
GROUP BY p.category_id, cl.name`

export const BRANDS_SQL = `${BASE_CTE}
SELECT b.id AS id, b.name AS name, ${SOLD}
FROM l ${JOIN_PRODUCT}
LEFT JOIN models m ON m.id = p.model_id
LEFT JOIN brands b ON b.id = m.brand_id
${DONE}
GROUP BY b.id, b.name`

export const MODELS_SQL = `${BASE_CTE}
SELECT m.id AS id, m.name AS name, m.year_from AS year_from, m.year_to AS year_to,
       b.name AS brand, ${SOLD}
FROM l ${JOIN_PRODUCT}
LEFT JOIN models m ON m.id = p.model_id
LEFT JOIN brands b ON b.id = m.brand_id
${DONE}
GROUP BY m.id, m.name, m.year_from, m.year_to, b.name`

// ------------------------------------------------------------------ rows

type Sold = { qty: number; amount: number; orders: number }
export type ProductRow = Sold & { id: number | null; name: string; sku: string; category: string }
export type NamedRow = Sold & { id: number | null; name: string }
export type ModelRow = NamedRow & { brand: string }

const num = (v: unknown) => (v == null ? 0 : Number(v))
const idOf = (v: unknown) => (v == null ? null : Number(v))
const str = (v: unknown, fallback: string) =>
  typeof v === 'string' && v.trim() ? v.trim() : fallback
const sold = (r: Record<string, unknown>): Sold => ({
  qty: num(r.qty),
  amount: num(r.amount),
  orders: num(r.orders),
})

export function toGroupTotals(rows: Record<string, unknown>[]): GroupTotals[] {
  return rows.map((r) => ({
    group: r.grp as StatusGroup,
    orders: num(r.orders),
    amount: num(r.amount),
    qty: num(r.qty),
  }))
}

export function toProductRows(rows: Record<string, unknown>[]): ProductRow[] {
  return rows.map((r) => ({
    id: idOf(r.id),
    name: str(r.name, r.id == null ? 'Видалений товар' : `Товар #${String(r.id)}`),
    sku: str(r.sku, '—'),
    category: str(r.category, 'Без категорії'),
    ...sold(r),
  }))
}

export function toNamedRows(rows: Record<string, unknown>[], empty: string): NamedRow[] {
  return rows.map((r) => ({ id: idOf(r.id), name: str(r.name, empty), ...sold(r) }))
}

/** «Navara 2005–2015» — the name alone is not unique across generations. */
export function modelLabel(name: unknown, from: unknown, to: unknown): string {
  const n = str(name, 'Без моделі')
  if (from == null) return n
  return to == null ? `${n} ${num(from)}+` : `${n} ${num(from)}–${num(to)}`
}

export function toModelRows(rows: Record<string, unknown>[]): ModelRow[] {
  return rows.map((r) => ({
    id: idOf(r.id),
    name: r.id == null ? 'Без моделі' : modelLabel(r.name, r.year_from, r.year_to),
    brand: str(r.brand, '—'),
    ...sold(r),
  }))
}

// ------------------------------------------------------------------ report

export type AnalyticsReport = {
  kpis: KpiCompare
  status: StatusRow
  products: ProductRow[]
  categories: NamedRow[]
  brands: NamedRow[]
  models: ModelRow[]
  leaders: {
    products: ProductRow[]
    categories: NamedRow[]
    brands: NamedRow[]
    models: ModelRow[]
  }
}

export async function loadAnalytics(db: Queryable, period: Period): Promise<AnalyticsReport> {
  const cur = [period.current.from.toISOString(), period.current.to.toISOString()]
  const prev = [period.previous.from.toISOString(), period.previous.to.toISOString()]
  const [g, gPrev, p, c, b, m] = await Promise.all([
    db.query(GROUP_TOTALS_SQL, cur),
    db.query(GROUP_TOTALS_SQL, prev),
    db.query(PRODUCTS_SQL, cur),
    db.query(CATEGORIES_SQL, cur),
    db.query(BRANDS_SQL, cur),
    db.query(MODELS_SQL, cur),
  ])
  const groups = toGroupTotals(g.rows)
  const products = toProductRows(p.rows)
  const categories = toNamedRows(c.rows, 'Без категорії')
  const brands = toNamedRows(b.rows, 'Без марки')
  const models = toModelRows(m.rows)
  return {
    kpis: compareKpis(kpis(groups), kpis(toGroupTotals(gPrev.rows))),
    status: statusRow(groups),
    products,
    categories,
    brands,
    models,
    leaders: {
      products: top(products),
      categories: top(categories),
      brands: top(brands),
      models: top(models),
    },
  }
}
