/**
 * Prices to Prom (Р92, STAGE_PRICE_SYNC_1 step 5). Behind `PROM_PRICE_PUSH=true`
 * and `PROM_API_TOKEN`. Every 10 s: due `pending` rows of `price-pushes` (≤ 100,
 * one `POST /products/edit`), each with the product's price AT SENDING TIME —
 * the latest price wins; the body carries only `{ id: promId, price }`.
 *  - listed in `processed_ids` → `sent` (sentPrice, sentAt) — unless the price
 *    changed meanwhile: then the row stays `pending` and goes again;
 *  - in `errors`, missing from the answer, or the call failed → retry after 1, 2,
 *    5, 15, 30, 60 min; the 5th failure → `failed` + Telegram;
 *  - `warnings` → a log line;
 *  - the price already sent (`sentPrice`) → `sent` without a call;
 *  - no promId any more, «Ціна від» / not UAH → the row is removed.
 * Logs: sku and promId only.
 */
import type { Pool } from 'pg'

import { log } from '@/integrations/http'
import {
  createPromClient,
  promApiConfig,
  type PromClient,
  type PromEditResult,
  type PromPrice,
} from '@/integrations/prom/api'
import { pricePushFailedMessage } from '@/integrations/telegram/messages'
import { getSiteUrl } from '@/lib/env'
import { pgPool } from '@/lib/keycrm/db'
import { getPayloadClient } from '@/lib/payload'
import { isPromPricePush } from '@/lib/prices/config'
import { PROM_PRICE_SKIP_REASONS } from '@/lib/prices/prom-queue'
import { enqueueTelegram } from '@/lib/telegram/outbox'

const SCOPE = 'prom-prices'
export const PRICE_SYNC_MS = 10_000
export const PUSH_BATCH = 100
export const MAX_FAILURES = 5
const BACKOFF_MIN = [1, 2, 5, 15, 30, 60]

/** Pause after `attempts` failures (≥ 1): 1, 2, 5, 15, 30, 60 min. */
export function pushRetryDelayMs(attempts: number): number {
  const i = Math.min(Math.max(attempts, 1), BACKOFF_MIN.length) - 1
  return BACKOFF_MIN[i] * 60_000
}

export type PushRow = {
  id: number
  productId: number | null
  sku: string
  promId: string | null
  price: number | null
  sentPrice: number | null
  attempts: number
  reasons: string[]
}

export type PushDeps = {
  due(now: Date, limit: number): Promise<PushRow[]>
  send(items: PromPrice[]): Promise<PromEditResult>
  /** `sent` unless the product's price moved meanwhile (then `pending` again). */
  markSent(id: number, price: number): Promise<void>
  markRetry(
    id: number,
    v: { attempts: number; nextAttemptAt: Date; lastError: string },
  ): Promise<void>
  markFailed(id: number, v: { attempts: number; lastError: string }): Promise<void>
  remove(id: number): Promise<void>
  notifyFailed(row: PushRow, error: string, attempts: number): Promise<void>
  now(): Date
  log(level: 'info' | 'warn' | 'error', msg: string): void
}

export type PushStats = { sent: number; retried: number; failed: number; removed: number }

const promIdOf = (r: PushRow) => {
  const n = Number(String(r.promId ?? '').trim())
  return Number.isInteger(n) && n > 0 ? n : null
}

export async function runPricePushPass(deps: PushDeps): Promise<PushStats> {
  const stats: PushStats = { sent: 0, retried: 0, failed: 0, removed: 0 }
  const now = deps.now()
  const rows = await deps.due(now, PUSH_BATCH)
  const toSend: (PushRow & { pid: number; p: number })[] = []

  const fail = async (r: PushRow, error: string) => {
    const attempts = r.attempts + 1
    if (attempts >= MAX_FAILURES) {
      await deps.markFailed(r.id, { attempts, lastError: error })
      await deps.notifyFailed(r, error, attempts)
      stats.failed += 1
      deps.log('warn', `${r.sku} promId ${r.promId}: failed after ${attempts} — ${error}`)
    } else {
      const nextAttemptAt = new Date(now.getTime() + pushRetryDelayMs(attempts))
      await deps.markRetry(r.id, { attempts, nextAttemptAt, lastError: error })
      stats.retried += 1
      deps.log('warn', `${r.sku} promId ${r.promId}: attempt ${attempts} — ${error}`)
    }
  }

  for (const r of rows) {
    const pid = promIdOf(r)
    if (
      r.productId == null ||
      pid == null ||
      r.reasons.some((x) => PROM_PRICE_SKIP_REASONS.has(x))
    ) {
      await deps.remove(r.id)
      stats.removed += 1
      continue
    }
    const p = Number(r.price)
    if (!(p > 0)) {
      await fail(r, `ціна сайту ${String(r.price)}`)
      continue
    }
    if (r.sentPrice != null && Number(r.sentPrice) === p) {
      await deps.markSent(r.id, p)
      stats.sent += 1
      continue
    }
    toSend.push({ ...r, pid, p })
  }
  if (!toSend.length) return stats

  let res: PromEditResult
  try {
    res = await deps.send(toSend.map((r) => ({ id: r.pid, price: r.p })))
  } catch (e) {
    for (const r of toSend)
      await fail(r, `Prom: ${String(e instanceof Error ? e.message : e)}`.slice(0, 300))
    return stats
  }
  const processed = new Set(res.processed)
  for (const r of toSend) {
    const key = String(r.pid)
    if (res.warnings[key]) deps.log('warn', `${r.sku} promId ${key}: warning ${res.warnings[key]}`)
    if (processed.has(r.pid) && !res.errors[key]) {
      await deps.markSent(r.id, r.p)
      stats.sent += 1
      deps.log('info', `${r.sku} promId ${key}: ${r.p} sent`)
    } else {
      await fail(r, (res.errors[key] ?? 'немає в processed_ids').slice(0, 300))
    }
  }
  return stats
}

// ---------------------------------------------------------------- database

export function pgPushDeps(pool: Pool, client: PromClient, siteUrl: string): PushDeps {
  return {
    async due(now, limit) {
      const { rows } = await pool.query<{
        id: number
        product_id: number | null
        sku: string | null
        prom_id: string | null
        price: string | null
        sent_price: string | null
        attempts: string | null
        reasons: string[] | null
      }>(
        `SELECT pp.id, pp.product_id, p.sku, p.prom_id, p.price, pp.sent_price, pp.attempts,
                ARRAY(SELECT r.value::text FROM products_review_reasons r WHERE r.parent_id = p.id) AS reasons
           FROM price_pushes pp LEFT JOIN products p ON p.id = pp.product_id
          WHERE pp.status = 'pending' AND (pp.next_attempt_at IS NULL OR pp.next_attempt_at <= $1)
          ORDER BY pp.next_attempt_at NULLS FIRST, pp.id
          LIMIT $2`,
        [now.toISOString(), limit],
      )
      return rows.map((r) => ({
        id: r.id,
        productId: r.product_id,
        sku: r.sku ?? '',
        promId: r.prom_id,
        price: r.price == null ? null : Number(r.price),
        sentPrice: r.sent_price == null ? null : Number(r.sent_price),
        attempts: Number(r.attempts ?? 0),
        reasons: r.reasons ?? [],
      }))
    },
    send: (items) => client.editPrices(items),
    async markSent(id, price) {
      await pool.query(
        `UPDATE price_pushes pp
            SET status = (CASE WHEN p.price = $2 THEN 'sent' ELSE 'pending' END)::enum_price_pushes_status,
                sent_price = $2, sent_at = now(), attempts = 0, next_attempt_at = now(),
                last_error = NULL, updated_at = now()
           FROM products p
          WHERE pp.id = $1 AND p.id = pp.product_id`,
        [id, price],
      )
    },
    async markRetry(id, v) {
      await pool.query(
        `UPDATE price_pushes SET attempts = $2, next_attempt_at = $3, last_error = $4, updated_at = now()
          WHERE id = $1 AND status = 'pending'`,
        [id, v.attempts, v.nextAttemptAt.toISOString(), v.lastError],
      )
    },
    async markFailed(id, v) {
      await pool.query(
        `UPDATE price_pushes SET status = 'failed', attempts = $2, last_error = $3, updated_at = now()
          WHERE id = $1 AND status = 'pending'`,
        [id, v.attempts, v.lastError],
      )
    },
    async remove(id) {
      await pool.query(`DELETE FROM price_pushes WHERE id = $1`, [id])
    },
    async notifyFailed(row, error, attempts) {
      const payload = await getPayloadClient()
      await enqueueTelegram(payload, {
        kind: 'prices',
        refId: `push-${row.id}-${Date.now()}`,
        text: pricePushFailedMessage({
          sku: row.sku,
          price: Number(row.price),
          error,
          attempts,
          adminUrl: `${siteUrl}/admin/collections/price-pushes/${row.id}`,
        }),
      })
    },
    now: () => new Date(),
    log: (level, msg) => log(SCOPE, level, msg),
  }
}

let client: PromClient | null = null

/** Worker tick. */
export async function runPricePush(): Promise<PushStats | null> {
  if (!isPromPricePush()) return null
  const cfg = promApiConfig()
  if (!cfg) return null
  client ??= createPromClient(cfg)
  const payload = await getPayloadClient()
  return runPricePushPass(pgPushDeps(pgPool(payload), client, getSiteUrl()))
}
