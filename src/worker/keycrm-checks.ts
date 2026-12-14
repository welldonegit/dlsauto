/**
 * KeyCRM tasks of the «Фіди» page (batch 26.4, path Б; ARCH §12–§14), queued
 * by the page as `keycrm-checks` rows and run here, one at a time, through the
 * worker's KeyCRM limiter. Every read is by the skus of NEW products only
 * (owner 13.12, Б5) — never the whole KeyCRM catalog:
 *  - `check` «Звірити з KeyCRM»: like `keycrm:link-ids` without writing —
 *    groups «пов'язано», «знайдено, можна прив'язати», «розбіжності», «немає
 *    в KeyCRM», «не перевірено» with their skus. Changes nothing;
 *  - `link` «Прив'язати знайдені»: links the unambiguous matches with the
 *    logic of the Р84 pass (`linkVerdicts`; stock from KeyCRM, opening);
 *    mismatches are only shown;
 *  - `file` «Не пов'язані з KeyCRM»: a fresh reconcile — unambiguous matches
 *    linked, mismatches to the list, «не перевірено» left out — then the
 *    products whose absence it confirmed become an issued file
 *    (`keycrm-file-exports`). Refused while «Автопередача» is on; KeyCRM not
 *    readable → no file.
 */
import { log } from '@/integrations/http'
import { keycrmConfig } from '@/integrations/keycrm'
import { pgPool, stockTags } from '@/lib/keycrm/db'
import {
  linkVerdicts,
  loadNewCandidates,
  readAndClassify,
  type CandidateScope,
} from '@/lib/keycrm/new-products'
import { revalidateFromWorker } from '@/lib/keycrm/revalidate'
import type { CheckResult } from '@/lib/keycrm/checks'
import { getPayloadClient } from '@/lib/payload'

import { kc } from './keycrm'

const SCOPE = 'keycrm'

/** A user-facing refusal (stored as the task's error). */
class CheckRefused extends Error {}

type Task = {
  id: number
  kind: 'check' | 'link' | 'file'
  batch_id: number | null
  author_id: number | null
}

/** A task left `running` by a stopped worker runs again (every task is safe to repeat). */
export async function requeueStaleChecks(): Promise<void> {
  const payload = await getPayloadClient()
  await pgPool(payload).query(
    `UPDATE keycrm_checks SET state = 'queued', updated_at = now() WHERE state = 'running'`,
  )
}

export async function runKeycrmChecks(): Promise<number> {
  const payload = await getPayloadClient()
  const pool = pgPool(payload)
  const claim = await pool.query<Task>(
    `UPDATE keycrm_checks SET state = 'running', started_at = now(), updated_at = now()
      WHERE id = (SELECT id FROM keycrm_checks WHERE state = 'queued' ORDER BY id
                   LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, kind::text AS kind, batch_id, author_id`,
  )
  const task = claim.rows[0]
  if (!task) return 0
  try {
    const result = await runTask(task)
    await pool.query(
      `UPDATE keycrm_checks SET state = 'done', result = $2, finished_at = now(), updated_at = now()
        WHERE id = $1`,
      [task.id, JSON.stringify(result)],
    )
    log(SCOPE, 'info', `check #${task.id} (${task.kind}) done`)
  } catch (err) {
    const msg =
      err instanceof CheckRefused ? err.message : 'Не вдалося виконати — спробуйте пізніше.'
    if (!(err instanceof CheckRefused))
      log(SCOPE, 'error', `check #${task.id} (${task.kind}) failed: ${String(err)}`)
    await pool.query(
      `UPDATE keycrm_checks SET state = 'failed', error = $2, finished_at = now(), updated_at = now()
        WHERE id = $1`,
      [task.id, msg],
    )
  }
  return 1
}

const SCOPE_OF: Record<Task['kind'], CandidateScope> = {
  check: 'check',
  link: 'link',
  file: 'file',
}

async function runTask(task: Task): Promise<CheckResult> {
  const cfg = keycrmConfig()
  if (!cfg.enabled)
    throw new CheckRefused('Інтеграцію з KeyCRM вимкнено на сервері — звірка неможлива.')
  const payload = await getPayloadClient()
  const pool = pgPool(payload)
  if (task.kind === 'file') {
    const feeds = await payload.findGlobal({ slug: 'feeds', depth: 0 })
    if (feeds.keycrm?.autoTransfer === true)
      throw new CheckRefused(
        'Поки ввімкнена автопередача, файл «Не пов’язані з KeyCRM» не видається.',
      )
  }
  const readAt = new Date()
  const rows = await loadNewCandidates(pool, SCOPE_OF[task.kind], {
    batchId: task.batch_id,
    limit: 2000,
  })
  const result: CheckResult = {
    kind: task.kind,
    total: rows.length,
    linked: [],
    found: [],
    mismatches: [],
    missing: [],
    unverified: [],
    opened: [],
    stockWritten: [],
    manualCheck: [],
    exportId: null,
    exportCount: 0,
  }
  // «Звірити»: already linked new products are reported as they are, not re-read.
  const toRead = task.kind === 'check' ? rows.filter((r) => r.keycrmOfferId == null) : rows
  if (task.kind === 'check')
    result.linked = rows.filter((r) => r.keycrmOfferId != null).map((r) => r.sku)

  const { verdicts, unverified } = await readAndClassify(kc(cfg), pool, toRead)
  result.unverified = unverified
  result.missing = verdicts
    .filter((v) => v.kind === 'missing')
    .map((v) => v.sku)
    .filter((sku) => toRead.find((r) => r.sku === sku)?.keycrmOfferId == null)
  if (task.kind === 'file' && toRead.length && unverified.length === toRead.length)
    throw new CheckRefused('KeyCRM недоступний або відповів не повністю — файл не сформовано.')

  if (task.kind === 'check') {
    for (const v of verdicts) {
      if (v.kind === 'link') result.found.push(v.sku)
      else if (v.kind === 'mismatch') result.mismatches.push({ sku: v.sku, text: v.text })
    }
    return result
  }

  const stats = await linkVerdicts(
    { client: kc(cfg), pool, warehouseId: cfg.warehouseId },
    toRead,
    verdicts,
    { markMismatch: task.kind === 'file' },
  )
  result.linked = stats.linked
  result.opened = stats.opened
  result.mismatches = stats.mismatches
  result.stockWritten = stats.stockWritten
  result.manualCheck = stats.manualCheck
  if (stats.touched.length) await revalidateFromWorker(stockTags(stats.touched))

  if (task.kind === 'file' && result.missing.length) {
    const missing = new Set(result.missing)
    const items = toRead
      .filter((r) => missing.has(r.sku))
      .map((r) => ({ id: r.id, sku: r.sku, quantity: r.quantity + r.inReserve }))
    const ins = await pool.query<{ id: number }>(
      `INSERT INTO keycrm_file_exports (check_id, author_id, batch_id, read_at, count, items)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [task.id, task.author_id, task.batch_id, readAt, items.length, JSON.stringify(items)],
    )
    result.exportId = ins.rows[0]?.id ?? null
    result.exportCount = items.length
  }
  return result
}
