import { describe, expect, it, vi } from 'vitest'

import { createPromClient, parseEditResponse, type PromPrice } from '@/integrations/prom/api'

import {
  MAX_FAILURES,
  pushRetryDelayMs,
  runPricePushPass,
  type PushDeps,
  type PushRow,
} from './price-sync'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

const NOW = new Date('2026-12-18T12:00:00Z')

const row = (over: Partial<PushRow> = {}): PushRow => ({
  id: 1,
  productId: 10,
  sku: 'ACT06-0001',
  promId: '3100989299',
  price: 16000,
  sentPrice: null,
  attempts: 0,
  reasons: [],
  ...over,
})

function fakes(rows: PushRow[], answer: (items: PromPrice[]) => unknown | Promise<unknown>) {
  const calls = {
    sent: [] as [number, number][],
    retry: [] as [number, number, number][],
    failed: [] as [number, number][],
    removed: [] as number[],
    notified: [] as number[],
    bodies: [] as PromPrice[][],
  }
  const deps: PushDeps = {
    due: async () => rows,
    send: async (items) => {
      calls.bodies.push(items)
      return parseEditResponse(await answer(items))
    },
    markSent: async (id, price) => void calls.sent.push([id, price]),
    markRetry: async (id, v) =>
      void calls.retry.push([id, v.attempts, v.nextAttemptAt.getTime() - NOW.getTime()]),
    markFailed: async (id, v) => void calls.failed.push([id, v.attempts]),
    remove: async (id) => void calls.removed.push(id),
    notifyFailed: async (r) => void calls.notified.push(r.id),
    now: () => NOW,
    log: () => {},
  }
  return { deps, calls }
}

describe('Prom answer', () => {
  it('reads processed_ids, errors and warnings by id', () => {
    expect(
      parseEditResponse({
        processed_ids: [1],
        errors: { '2': 'Invalid price' },
        warnings: { '1': { msg: 'x' } },
      }),
    ).toEqual({
      processed: [1],
      errors: { '2': 'Invalid price' },
      warnings: { '1': '{"msg":"x"}' },
    })
  })
  it('refuses an answer of another shape', () => {
    expect(() => parseEditResponse({ ok: true })).toThrow(/unexpected answer/)
  })
})

describe('Prom client', () => {
  it('sends only id and price, Bearer token, to /products/edit', async () => {
    const seen: { url: string; init?: RequestInit }[] = []
    const c = createPromClient(
      { token: 'T', baseUrl: 'http://stub/api/v1' },
      {
        fetchImpl: async (url, init) => {
          seen.push({ url, init })
          return new Response(JSON.stringify({ processed_ids: [5], errors: {}, warnings: {} }))
        },
      },
    )
    const items = [{ id: 5, price: 100, presence: 'available' }] as unknown as PromPrice[]
    await c.editPrices(items)
    expect(seen[0].url).toBe('http://stub/api/v1/products/edit')
    expect((seen[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer T')
    expect(JSON.parse(String(seen[0].init?.body))).toEqual([{ id: 5, price: 100 }])
  })
})

describe('price push pass', () => {
  it('processed → sent; the body is id + price at sending time', async () => {
    const { deps, calls } = fakes([row()], (items) => ({
      processed_ids: items.map((i) => i.id),
      errors: {},
      warnings: {},
    }))
    expect((await runPricePushPass(deps)).sent).toBe(1)
    expect(calls.bodies).toEqual([[{ id: 3100989299, price: 16000 }]])
    expect(calls.sent).toEqual([[1, 16000]])
  })

  it('an error for the id → retry after 1 min, then 2, 5, 15 …', async () => {
    const { deps, calls } = fakes([row({ attempts: 1 })], () => ({
      processed_ids: [],
      errors: { '3100989299': 'bad' },
      warnings: {},
    }))
    await runPricePushPass(deps)
    expect(calls.retry).toEqual([[1, 2, 2 * 60_000]])
    expect([1, 2, 3, 4, 5, 6, 7].map((a) => pushRetryDelayMs(a) / 60_000)).toEqual([
      1, 2, 5, 15, 30, 60, 60,
    ])
  })

  it('the 5th failure → failed + Telegram', async () => {
    const { deps, calls } = fakes([row({ attempts: MAX_FAILURES - 1 })], () => {
      throw new Error('down')
    })
    const s = await runPricePushPass(deps)
    expect(s.failed).toBe(1)
    expect(calls.failed).toEqual([[1, MAX_FAILURES]])
    expect(calls.notified).toEqual([1])
  })

  it('missing from processed_ids is a failure, not a success', async () => {
    const { deps, calls } = fakes([row()], () => ({ processed_ids: [], errors: {}, warnings: {} }))
    await runPricePushPass(deps)
    expect(calls.sent).toEqual([])
    expect(calls.retry[0][1]).toBe(1)
  })

  it('the price already on Prom → sent without a call', async () => {
    const { deps, calls } = fakes([row({ sentPrice: 16000 })], () => {
      throw new Error('no call expected')
    })
    await runPricePushPass(deps)
    expect(calls.bodies).toEqual([])
    expect(calls.sent).toEqual([[1, 16000]])
  })

  it('«Ціна від», not UAH or no promId → the row is removed, nothing sent', async () => {
    const { deps, calls } = fakes(
      [
        row({ id: 1, reasons: ['price_from'] }),
        row({ id: 2, promId: null }),
        row({ id: 3, productId: null }),
      ],
      () => ({ processed_ids: [], errors: {}, warnings: {} }),
    )
    await runPricePushPass(deps)
    expect(calls.removed).toEqual([1, 2, 3])
    expect(calls.bodies).toEqual([])
  })
})
