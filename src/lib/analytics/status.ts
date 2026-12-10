/**
 * Order status groups for the «Аналітика» admin page (stage 7, owner 09.12 /
 * 10.12). `orders.status` is free text: KeyCRM status group → text
 * (`STATUS_BY_GROUP`, webhook), plus two site-side values — «скасовано» (admin
 * cancel action) and «не оплачено» (monoPay invoice expired, reserve released).
 *
 * Rules (owner):
 *  - the CURRENT status counts: an order that later became «виконано» is a sale
 *    on its creation date; one that went «виконано» → «скасовано» is not;
 *  - «скасовано» and «не оплачено» → cancelled, even if KeyCRM never had the
 *    order (owner 10.12, step 0 answer);
 *  - otherwise an order KeyCRM does not know yet (not synced and no keycrmId)
 *    → placed, whatever its text;
 *  - an unknown status text → placed.
 *
 * The SQL `CASE` is generated from the same table, so the TS rule (tested) and
 * the query cannot drift apart.
 */

export const STATUS_GROUPS = ['placed', 'inWork', 'completed', 'cancelled'] as const
export type StatusGroup = (typeof STATUS_GROUPS)[number]

export const STATUS_GROUP_LABEL: Record<StatusGroup, string> = {
  placed: 'Оформлено',
  inWork: 'В роботі',
  completed: 'Виконано',
  cancelled: 'Скасовано',
}

/** Status text → group, for orders KeyCRM knows. */
export const STATUS_TEXT_GROUP: Record<string, StatusGroup> = {
  нове: 'placed',
  'в обробці': 'inWork',
  відправлено: 'inWork',
  виконано: 'completed',
  скасовано: 'cancelled',
  'не оплачено': 'cancelled',
}

/** Texts that mean «cancelled» even when KeyCRM never had the order. */
const CANCELLED_TEXTS = Object.keys(STATUS_TEXT_GROUP).filter(
  (t) => STATUS_TEXT_GROUP[t] === 'cancelled',
)

export type OrderStatusInput = {
  status?: string | null
  syncStatus?: string | null
  keycrmId?: string | null
}

/** KeyCRM has the order: it was synced, or a webhook already linked it. */
export function isKnownToKeycrm(o: OrderStatusInput): boolean {
  return o.syncStatus === 'synced' || Boolean(o.keycrmId)
}

export function statusGroup(o: OrderStatusInput): StatusGroup {
  const text = o.status?.trim() ?? ''
  if (CANCELLED_TEXTS.includes(text)) return 'cancelled'
  if (!isKnownToKeycrm(o)) return 'placed'
  return STATUS_TEXT_GROUP[text] ?? 'placed'
}

/**
 * Site order marker: the checkout always stores an idempotency key (generated
 * by the checkout form). KeyCRM webhooks never create orders (an unknown order
 * is skipped), so the only other way into `orders` is a hand-made record in the
 * admin — it has no key and stays out of the analytics.
 */
export function isSiteOrder(o: { idempotencyKey?: string | null }): boolean {
  return Boolean(o.idempotencyKey)
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`

/** SQL twin of `isSiteOrder` for the `orders` alias `o`. */
export const SITE_ORDER_SQL = `o.idempotency_key IS NOT NULL AND o.idempotency_key <> ''`

/** SQL twin of `statusGroup` for the `orders` alias `o`. */
export const STATUS_GROUP_SQL = [
  'CASE',
  `WHEN btrim(coalesce(o.status, '')) IN (${CANCELLED_TEXTS.map(lit).join(', ')}) THEN 'cancelled'`,
  `WHEN NOT (o.sync_status = 'synced' OR coalesce(o.keycrm_id, '') <> '') THEN 'placed'`,
  ...Object.entries(STATUS_TEXT_GROUP)
    .filter(([, g]) => g !== 'cancelled')
    .map(([t, g]) => `WHEN btrim(o.status) = ${lit(t)} THEN ${lit(g)}`),
  `ELSE 'placed'`,
  'END',
].join(' ')
