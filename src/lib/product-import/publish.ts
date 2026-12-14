import type { Payload } from 'payload'

import { KEYCRM_ISSUE_LABEL, type KeycrmIssue } from '@/lib/rules/keycrm-issue'
import { LIFECYCLE_WRITE, publishCheck, type QueuedPhoto } from '@/lib/rules/lifecycle'

import { ImportError, pool } from './service'

/**
 * Publishing new products (batch 26, session 26.3; ARCH §2.2). «Опублікувати
 * вибрані» on the import page and «Опублікувати» in the card: a draft whose
 * photos are all processed and whose main photo is good becomes
 * `awaiting_keycrm` — still seen nowhere on the site until KeyCRM has it with a
 * positive stock (the stock rule opens it). Nothing is sent anywhere here: the
 * Р84 worker links it once the file «Не пов'язані з KeyCRM» made the card (the
 * worker never creates cards — owner 14.12). «Повернути в
 * чернетку» takes a product that is not open yet back; KeyCRM is never touched.
 */

type Row = {
  id: number
  sku: string
  name: string | null
  lifecycle: string
  batch: number | null
  needs_review: boolean | null
  keycrm_offer_id: number | null
  first_published_at: Date | null
  keycrm_issue: KeycrmIssue | null
  keycrm_issue_text: string | null
  photos: number[] | null
  queue: { role: QueuedPhoto['role']; state: QueuedPhoto['state']; media: number | null }[] | null
}

const SELECT = `
  SELECT p.id, p.sku, l.name, p.lifecycle::text AS lifecycle, p.import_batch_id AS batch,
         p.needs_review, p.keycrm_offer_id, p.first_published_at,
         p.keycrm_issue::text AS keycrm_issue, p.keycrm_issue_text,
         (SELECT array_agg(r.media_id ORDER BY r."order", r.id) FROM products_rels r
           WHERE r.parent_id = p.id AND r.path = 'photos' AND r.media_id IS NOT NULL) AS photos,
         (SELECT json_agg(json_build_object('role', q.role, 'state', q.state, 'media', q.media_id))
            FROM import_photos q WHERE q.product_id = p.id) AS queue
    FROM products p
    LEFT JOIN products_locales l ON l._parent_id = p.id AND l._locale = 'uk'`

const check = (r: Row) =>
  publishCheck({
    lifecycle: r.lifecycle as 'draft',
    photos: (r.photos ?? []).map(Number),
    queue: (r.queue ?? []).map((q) => ({ role: q.role, state: q.state, mediaId: q.media })),
  })

/** A draft as the page lists it. */
export type DraftView = {
  id: number
  sku: string
  name: string
  batch: number | null
  review: boolean
  ready: boolean
  /** Why it cannot be published yet. */
  reason: string | null
}

/** Drafts (import and hand-made), newest first, with their readiness. */
export async function loadDrafts(payload: Payload, limit = 500): Promise<DraftView[]> {
  const { rows } = await pool(payload).query<Row>(
    `${SELECT} WHERE p.lifecycle = 'draft' ORDER BY p.id DESC LIMIT $1`,
    [limit],
  )
  return rows.map((r) => {
    const c = check(r)
    return {
      id: r.id,
      sku: r.sku,
      name: r.name ?? '',
      batch: r.batch,
      review: r.needs_review === true,
      ready: c.ok,
      reason: c.ok ? null : c.reason,
    }
  })
}

export type PublishResult = {
  published: { id: number; sku: string }[]
  skipped: { id: number; sku: string; reason: string }[]
}

/**
 * Publish the given drafts, each on its own: checked again right before the
 * write (the page may be stale), a product already published is skipped
 * without an error — a repeated click changes nothing.
 */
export async function publishProducts(payload: Payload, ids: number[]): Promise<PublishResult> {
  const out: PublishResult = { published: [], skipped: [] }
  const unique = [...new Set(ids.filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, 500)
  if (!unique.length) throw new ImportError('Оберіть товари.', 400)
  for (const id of unique) {
    const { rows } = await pool(payload).query<Row>(`${SELECT} WHERE p.id = $1`, [id])
    const r = rows[0]
    if (!r) {
      out.skipped.push({ id, sku: '', reason: 'Товар не знайдено.' })
      continue
    }
    if (r.lifecycle === 'awaiting_keycrm' || r.lifecycle === 'open') {
      out.skipped.push({ id, sku: r.sku, reason: 'Уже опубліковано.' })
      continue
    }
    const c = check(r)
    if (!c.ok) {
      out.skipped.push({ id, sku: r.sku, reason: c.reason })
      continue
    }
    // Conditional on the stored life cycle: a parallel click publishes once.
    const res = await payload.update({
      collection: 'products',
      where: { and: [{ id: { equals: id } }, { lifecycle: { equals: 'draft' } }] },
      data: {
        lifecycle: 'awaiting_keycrm',
        firstPublishedAt: (r.first_published_at ?? new Date()).toISOString(),
        keycrmIssue: null,
        keycrmIssueText: null,
        keycrmIssueAt: null,
      },
      depth: 0,
      overrideAccess: true,
      context: { [LIFECYCLE_WRITE]: true },
    })
    if (res.docs.length) out.published.push({ id, sku: r.sku })
    else if (res.errors.length)
      out.skipped.push({ id, sku: r.sku, reason: res.errors[0]?.message ?? 'Помилка збереження.' })
    else out.skipped.push({ id, sku: r.sku, reason: 'Уже опубліковано.' })
  }
  return out
}

/**
 * «Повернути в чернетку»: a published product the site has not opened yet goes
 * back to a draft (hidden, not sent to KeyCRM). An opened one is hidden the
 * usual way (status «Прихований»). KeyCRM is not touched either way.
 */
export async function unpublishProduct(payload: Payload, id: number): Promise<void> {
  const res = await payload.update({
    collection: 'products',
    where: { and: [{ id: { equals: id } }, { lifecycle: { equals: 'awaiting_keycrm' } }] },
    data: { lifecycle: 'draft', keycrmIssue: null, keycrmIssueText: null, keycrmIssueAt: null },
    depth: 0,
    overrideAccess: true,
    context: { [LIFECYCLE_WRITE]: true },
  })
  if (!res.docs.length)
    throw new ImportError(
      'Повернути в чернетку можна лише товар, що очікує KeyCRM (ще не відкритий).',
      409,
    )
}

/** One product of the «Не передано в KeyCRM» list. */
export type KeycrmIssueView = {
  id: number
  sku: string
  name: string
  issue: KeycrmIssue
  label: string
  text: string | null
  since: string | null
  linked: boolean
}

/** «Не передано в KeyCRM»: published new products that did not open, with the reason. */
export async function loadKeycrmIssues(payload: Payload, limit = 500): Promise<KeycrmIssueView[]> {
  const { rows } = await pool(payload).query<{
    id: number
    sku: string
    name: string | null
    issue: KeycrmIssue
    text: string | null
    since: Date | null
    offer: number | null
  }>(
    `SELECT p.id, p.sku, l.name, p.keycrm_issue::text AS issue, p.keycrm_issue_text AS text,
            p.keycrm_issue_at AS since, p.keycrm_offer_id AS offer
       FROM products p
       LEFT JOIN products_locales l ON l._parent_id = p.id AND l._locale = 'uk'
      WHERE p.lifecycle = 'awaiting_keycrm' AND p.keycrm_issue IS NOT NULL
      ORDER BY p.keycrm_issue_at DESC NULLS LAST, p.id DESC LIMIT $1`,
    [limit],
  )
  return rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name ?? '',
    issue: r.issue,
    label: KEYCRM_ISSUE_LABEL[r.issue] ?? r.issue,
    text: r.text,
    since: r.since ? new Date(r.since).toISOString() : null,
    linked: r.offer != null,
  }))
}

/** Published new products still waiting for KeyCRM without a reason yet. */
export async function countAwaiting(payload: Payload): Promise<number> {
  const { rows } = await pool(payload).query<{ n: number }>(
    `SELECT count(*)::int AS n FROM products
      WHERE lifecycle = 'awaiting_keycrm' AND keycrm_issue IS NULL`,
  )
  return rows[0]?.n ?? 0
}

/** The card's publish block: life cycle, readiness, the KeyCRM reason. */
export type ProductPublishState = {
  lifecycle: string
  ready: boolean
  reason: string | null
  issue: string | null
  issueText: string | null
  linked: boolean
}

export async function productPublishState(
  payload: Payload,
  id: number,
): Promise<ProductPublishState> {
  const { rows } = await pool(payload).query<Row>(`${SELECT} WHERE p.id = $1`, [id])
  const r = rows[0]
  if (!r) throw new ImportError('Товар не знайдено.', 404)
  const c = check(r)
  return {
    lifecycle: r.lifecycle,
    ready: c.ok,
    reason: c.ok ? null : c.reason,
    issue: r.keycrm_issue ? (KEYCRM_ISSUE_LABEL[r.keycrm_issue] ?? r.keycrm_issue) : null,
    issueText: r.keycrm_issue_text,
    linked: r.keycrm_offer_id != null,
  }
}
