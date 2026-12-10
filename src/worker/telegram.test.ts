import { describe, expect, it, vi } from 'vitest'
import type { Where } from 'payload'

import type { TelegramSendResult } from '@/integrations/telegram'

import {
  type OutboxDeps,
  type OutboxRow,
  KEEP_MS,
  SEND_PAUSE_MS,
  cleanupWhere,
  retryDelayMs,
  runTelegramCleanup,
  runTelegramOutbox,
} from './telegram'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

const NOW = new Date('2026-12-10T12:00:00Z')
const row = (id: number, over: Partial<OutboxRow> = {}): OutboxRow => ({
  id,
  kind: 'order',
  refId: String(id),
  text: `msg ${id}`,
  attempts: 0,
  createdAt: new Date(NOW.getTime() - 60_000).toISOString(),
  ...over,
})

function deps(rows: OutboxRow[], results: TelegramSendResult[]) {
  const calls = {
    sent: [] as unknown[],
    retry: [] as unknown[],
    failed: [] as unknown[],
    sleeps: [] as number[],
    logs: [] as string[],
  }
  const send = vi.fn(async () => results.shift() ?? { ok: true as const })
  const d: OutboxDeps = {
    due: async () => rows,
    markSent: async (id) => void calls.sent.push(id),
    markRetry: async (id, v) => void calls.retry.push({ id, ...v }),
    markFailed: async (id, v) => void calls.failed.push({ id, ...v }),
    send,
    sleep: async (ms) => void calls.sleeps.push(ms),
    now: () => NOW,
    log: (_l, m) => void calls.logs.push(m),
  }
  return { d, calls, send }
}

describe('runTelegramOutbox', () => {
  it('sends due rows one by one, ≥ 3 s apart, and marks each sent once', async () => {
    const { d, calls, send } = deps([row(1), row(2)], [])
    expect(await runTelegramOutbox(d)).toEqual({ sent: 2, retried: 0, failed: 0 })
    expect(send).toHaveBeenCalledTimes(2)
    expect(calls.sent).toEqual([1, 2])
    expect(calls.sleeps).toEqual([SEND_PAUSE_MS])
  })
  it('failure → retry later with growing pause, logs only kind and id', async () => {
    const { d, calls } = deps(
      [row(1, { attempts: 2 })],
      [{ ok: false, status: 502, error: '502 Bad Gateway' }],
    )
    await runTelegramOutbox(d)
    expect(calls.retry).toEqual([
      {
        id: 1,
        attempts: 3,
        nextAttemptAt: new Date(NOW.getTime() + 5 * 60_000),
        lastError: '502 Bad Gateway',
      },
    ])
    expect(calls.sent).toEqual([])
    expect(calls.logs).toEqual(['order 1: attempt 3 failed (502)'])
  })
  it('429 waits at least retry_after and stops the pass', async () => {
    const { d, calls, send } = deps(
      [row(1), row(2)],
      [{ ok: false, status: 429, retryAfterSec: 600, error: '429 Too Many Requests' }],
    )
    await runTelegramOutbox(d)
    expect(send).toHaveBeenCalledTimes(1)
    expect(calls.retry).toMatchObject([{ id: 1, nextAttemptAt: new Date(NOW.getTime() + 600_000) }])
  })
  it('a row older than 24 h fails without sending', async () => {
    const old = row(1, { createdAt: new Date(NOW.getTime() - 25 * 3600_000).toISOString() })
    const { d, calls, send } = deps([old], [])
    await runTelegramOutbox(d)
    expect(send).not.toHaveBeenCalled()
    expect(calls.failed).toMatchObject([{ id: 1, failedAt: NOW }])
  })
  it('off (no sender) → nothing read or sent', async () => {
    const { d } = deps([row(1)], [])
    const due = vi.fn(d.due)
    expect(await runTelegramOutbox({ ...d, due, send: undefined })).toEqual({
      sent: 0,
      retried: 0,
      failed: 0,
    })
    expect(due).not.toHaveBeenCalled()
  })
  it('backoff: 1, 2, 5, 15, 30, 60 min, then hourly', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => retryDelayMs(n) / 60_000)).toEqual([
      1, 2, 5, 15, 30, 60, 60, 60,
    ])
  })
})

describe('runTelegramCleanup', () => {
  type Row = { id: number; status: string; sentAt?: string; failedAt?: string }
  const day = 24 * 3600_000
  const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * day).toISOString()

  /** In-memory table that understands the clean-up's where-clauses. */
  function table(rows: Row[]) {
    const matches = (r: Row, w: Where): boolean =>
      ((w.and ?? []) as Where[]).every((c) => {
        const [field, cond] = Object.entries(c)[0] as [keyof Row, Record<string, string>]
        if ('equals' in cond) return r[field] === cond.equals
        if ('less_than' in cond) return r[field] != null && String(r[field]) < cond.less_than
        return false
      })
    return {
      rows,
      async deleteWhere(w: Where) {
        const gone = rows.filter((r) => matches(r, w))
        for (const g of gone) rows.splice(rows.indexOf(g), 1)
        return gone.length
      },
    }
  }

  it('removes sent rows 30 days after sending and failed rows 30 days after failing', async () => {
    const t = table([
      { id: 1, status: 'sent', sentAt: at(31) },
      { id: 2, status: 'sent', sentAt: at(29) },
      { id: 3, status: 'failed', failedAt: at(30.5) },
      { id: 4, status: 'failed', failedAt: at(10) },
      // failed long after it was created: the 30 days count from failedAt
      { id: 5, status: 'failed', failedAt: at(1), sentAt: undefined },
      { id: 6, status: 'pending' },
      // a pending row is never removed, whatever its dates
      { id: 7, status: 'pending', sentAt: at(90), failedAt: at(90) },
    ])
    const logs: string[] = []
    const n = await runTelegramCleanup({
      deleteWhere: t.deleteWhere,
      now: () => NOW,
      log: (_l, m) => void logs.push(m),
    })
    expect(n).toBe(2)
    expect(t.rows.map((r) => r.id)).toEqual([2, 4, 5, 6, 7])
    expect(logs).toEqual(['outbox clean-up: 2 rows removed'])
  })

  it('cut-off is exactly 30 days', () => {
    const w = cleanupWhere(NOW)
    const cutoff = new Date(NOW.getTime() - KEEP_MS).toISOString()
    expect(w.sent).toEqual({
      and: [{ status: { equals: 'sent' } }, { sentAt: { less_than: cutoff } }],
    })
    expect(w.failed).toEqual({
      and: [{ status: { equals: 'failed' } }, { failedAt: { less_than: cutoff } }],
    })
  })
})
