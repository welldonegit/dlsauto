/**
 * Web side of the KeyCRM tasks (batch 26.4, path Б): the «Фіди» page queues a
 * `keycrm-checks` row and polls it; the worker runs it
 * (`src/worker/keycrm-checks.ts`). Web never calls KeyCRM for these (one
 * limiter, ARCH §14). Also the file «Не пов'язані з KeyCRM» from an issued
 * export and «Повторити» of the «Не передано в KeyCRM» list.
 */
import type { Pool } from 'pg'
import type { Payload } from 'payload'

import { KeycrmCatalogNameError, keycrmCatalogRows } from '@/integrations/keycrm/catalog'
import { loadKeycrmCatalogItems } from '@/lib/feeds/keycrm-catalog'
import { ImportError } from '@/lib/product-import/service'
import { fileExportState, type LatestFileExport } from '@/lib/rules/keycrm-file'
import { BLOCKING_ISSUES } from '@/lib/rules/keycrm-issue'
import { buildXlsx } from '@/lib/xlsx/write'

export type CheckKind = 'check' | 'link' | 'file'

/** What a task found (stored in `keycrm-checks.result`). */
export type CheckResult = {
  kind: CheckKind
  /** Products looked at. */
  total: number
  /** `check`: linked already; `link` / `file`: linked by this task. */
  linked: string[]
  /** `check` only: exactly one card with this sku — can be linked. */
  found: string[]
  mismatches: { sku: string; text: string }[]
  /** Absence confirmed by a complete read. */
  missing: string[]
  /** KeyCRM read incomplete — not in the file, not linked. */
  unverified: string[]
  opened: string[]
  /** Path Б: initial stock written once to a card made by our file. */
  stockWritten: string[]
  manualCheck: string[]
  /** `file`: the issued export and how many products it has. */
  exportId: number | null
  exportCount: number
}

export type CheckView = {
  id: number
  kind: CheckKind
  state: 'queued' | 'running' | 'done' | 'failed'
  createdAt: string
  finishedAt: string | null
  authorName: string | null
  batch: number | null
  result: CheckResult | null
  error: string | null
}

const pool = (payload: Payload): Pool => (payload.db as unknown as { pool: Pool }).pool

/** Who may queue which task: the file — staff; «Звірити» / «Прив'язати» — admin only. */
export function mayQueue(kind: CheckKind, role: string | null | undefined): boolean {
  if (kind === 'file') return role === 'admin' || role === 'manager'
  return role === 'admin'
}

export function isCheckKind(v: unknown): v is CheckKind {
  return v === 'check' || v === 'link' || v === 'file'
}

/**
 * Queue a task. One at a time (partial unique index): a second click or tab
 * gets 409 «вже виконується».
 */
export async function queueCheck(
  payload: Payload,
  kind: CheckKind,
  user: { id: number | string },
  batchId: number | null,
): Promise<number> {
  try {
    const { rows } = await pool(payload).query<{ id: number }>(
      `INSERT INTO keycrm_checks (kind, state, author_id, batch_id) VALUES ($1, 'queued', $2, $3)
       RETURNING id`,
      [kind, Number(user.id), batchId],
    )
    return rows[0].id
  } catch (e) {
    if ((e as { code?: string }).code === '23505')
      throw new ImportError('Звірка з KeyCRM уже виконується — дочекайтеся її завершення.', 409)
    throw e
  }
}

/** The latest task of each kind (the page shows their state and results). */
export async function latestChecks(payload: Payload): Promise<CheckView[]> {
  const { rows } = await pool(payload).query<{
    id: number
    kind: CheckKind
    state: CheckView['state']
    created_at: Date
    finished_at: Date | null
    author_name: string | null
    batch_id: number | null
    result: CheckResult | null
    error: string | null
  }>(
    `SELECT DISTINCT ON (c.kind) c.id, c.kind::text AS kind, c.state::text AS state, c.created_at,
            c.finished_at, u.name AS author_name, c.batch_id, c.result, c.error
       FROM keycrm_checks c LEFT JOIN users u ON u.id = c.author_id
      ORDER BY c.kind, c.id DESC`,
  )
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    state: r.state,
    createdAt: r.created_at.toISOString(),
    finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
    authorName: r.author_name,
    batch: r.batch_id,
    result: r.result,
    error: r.error,
  }))
}

/** The latest issued export (the page shows «Завантажити файл» only while it is fresh). */
export async function latestFileExport(payload: Payload): Promise<LatestFileExport | null> {
  const { rows } = await pool(payload).query<{ id: number; read_at: Date }>(
    `SELECT id, read_at FROM keycrm_file_exports ORDER BY id DESC LIMIT 1`,
  )
  return rows[0] ? { id: rows[0].id, readAt: rows[0].read_at.toISOString() } : null
}

/** Import batches that have published new products (filter of the file). */
export async function batchesWithPublished(
  payload: Payload,
): Promise<{ id: number; createdAt: string; count: number }[]> {
  const { rows } = await pool(payload).query<{ id: number; created_at: Date; n: number }>(
    `SELECT b.id, b.created_at, count(p.id)::int AS n FROM import_batches b
       JOIN products p ON p.import_batch_id = b.id AND p.lifecycle = 'awaiting_keycrm'
                      AND p.keycrm_offer_id IS NULL
      GROUP BY b.id ORDER BY b.created_at DESC LIMIT 30`,
  )
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at.toISOString(), count: r.n }))
}

/**
 * The file «Не пов'язані з KeyCRM» of an issued export — catalog only (В7: no
 * stock file), built by the same card function as path А
 * (`loadKeycrmCatalogItems`). Only the latest export, within an hour of its
 * reconcile; products linked, returned to
 * draft or blocked since then are left out.
 */
export async function buildUnlinkedFile(
  payload: Payload,
  exportId: number,
  now = Date.now(),
): Promise<{ file: Buffer; count: number; readAt: Date }> {
  const db = pool(payload)
  const { rows } = await db.query<{ id: number; read_at: Date; items: { id: number }[] | null }>(
    `SELECT id, read_at, items FROM keycrm_file_exports ORDER BY id DESC LIMIT 1`,
  )
  const ex = rows[0]
  const state = fileExportState(ex ? { id: ex.id, readAt: ex.read_at } : null, exportId, now)
  if (state === 'superseded')
    throw new ImportError('Цей файл застарів — сформуйте його заново.', 410)
  if (state === 'stale') throw new ImportError('Звірці понад годину — сформуйте файл заново.', 410)
  const ids = (ex.items ?? []).map((i) => Number(i.id)).filter((n) => Number.isSafeInteger(n))
  const still = ids.length
    ? await db.query<{ id: number }>(
        `SELECT id FROM products
          WHERE id = ANY($1::int[]) AND lifecycle = 'awaiting_keycrm' AND keycrm_offer_id IS NULL
            AND COALESCE(needs_review, false) = false
            AND (keycrm_issue IS NULL OR keycrm_issue NOT IN (${BLOCKING_ISSUES.map((i) => `'${i}'`).join(', ')}))`,
        [ids],
      )
    : { rows: [] }
  const keep = still.rows.map((r) => r.id)
  const items = keep.length
    ? await loadKeycrmCatalogItems(payload, { where: { id: { in: keep } } })
    : []
  let sheet: ReturnType<typeof keycrmCatalogRows>
  try {
    sheet = keycrmCatalogRows(items)
  } catch (e) {
    if (e instanceof KeycrmCatalogNameError) throw new ImportError(e.message, 409)
    throw e
  }
  return {
    file: buildXlsx('Товари', sheet),
    count: items.length,
    readAt: new Date(ex.read_at),
  }
}

/**
 * «Повторити» (26.4, simple form): a «розбіжність» is taken off; the product is
 * checked again by the next link or reconcile (Р84 pass, «Прив'язати
 * знайдені», the file). Conditional — a second click changes nothing. Other
 * reasons — 26.5.
 */
export async function retryIssue(payload: Payload, productId: number): Promise<boolean> {
  const res = await pool(payload).query(
    `UPDATE products SET keycrm_issue = NULL, keycrm_issue_text = NULL, keycrm_issue_at = NULL,
            updated_at = now()
      WHERE id = $1 AND lifecycle = 'awaiting_keycrm' AND keycrm_issue = 'mismatch'`,
    [productId],
  )
  return (res.rowCount ?? 0) > 0
}
