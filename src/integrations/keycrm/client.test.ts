import { describe, expect, it, vi } from 'vitest'

import { findOrderBySourceUuid, getStocks, isSourceUuidTaken } from './api'
import {
  buildQuery,
  createKeycrmClient,
  createLimiter,
  KeycrmError,
  KeycrmReadOnlyError,
  redact,
} from './client'

/** Fake clock: sleep advances time instantly and records the pauses. */
function fakeClock() {
  let t = 0
  const pauses: number[] = []
  return {
    now: () => t,
    sleep: async (ms: number) => {
      pauses.push(ms)
      t += ms
    },
    pauses,
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('limiter', () => {
  it('spaces call starts by ≥ minInterval and runs them in order', async () => {
    const clock = fakeClock()
    const lim = createLimiter({ minIntervalMs: 3000, now: clock.now, sleep: clock.sleep })
    const starts: number[] = []
    await Promise.all(
      [1, 2, 3, 4].map((n) =>
        lim.schedule(async () => {
          starts.push(clock.now())
          return n
        }),
      ),
    )
    expect(starts).toEqual([0, 3000, 6000, 9000])
    // 20 calls → spread over ≥ 57 s, i.e. never more than 20 in a minute
  })

  it('keeps the queue going after a failed call', async () => {
    const clock = fakeClock()
    const lim = createLimiter({ minIntervalMs: 3000, now: clock.now, sleep: clock.sleep })
    const a = lim.schedule(async () => {
      throw new Error('boom')
    })
    const b = lim.schedule(async () => 'ok')
    await expect(a).rejects.toThrow('boom')
    await expect(b).resolves.toBe('ok')
  })

  it('tryNow refuses inside the gap and while the queue is busy', async () => {
    const clock = fakeClock()
    const lim = createLimiter({ minIntervalMs: 3000, now: clock.now, sleep: clock.sleep })
    expect(lim.tryNow(async () => 1)).not.toBeNull()
    expect(lim.tryNow(async () => 2)).toBeNull() // same instant
    await clock.sleep(3000)
    expect(lim.tryNow(async () => 3)).not.toBeNull()
  })
})

describe('client', () => {
  const mk = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, extra = {}) => {
    const clock = fakeClock()
    return {
      clock,
      client: createKeycrmClient({
        baseUrl: 'https://openapi.keycrm.app/v1',
        apiKey: 'k',
        fetchImpl,
        limiter: createLimiter({ minIntervalMs: 0, now: clock.now, sleep: clock.sleep }),
        sleep: clock.sleep,
        ...extra,
      }),
    }
  }

  it('sends Bearer auth and the filter query', async () => {
    const fetchImpl = vi.fn(async () => json(200, { data: [], total: 0 }))
    const { client } = mk(fetchImpl)
    await getStocks(client, { skus: ['FR06-0003', 'FR06-0004'] })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(
      'https://openapi.keycrm.app/v1/offers/stocks?limit=50&page=1&filter[offers_sku]=FR06-0003%2CFR06-0004',
    )
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k')
  })

  it('retries 429 and 5xx with a growing pause, then succeeds', async () => {
    const replies = [json(429, {}), json(502, {}), json(200, { ok: 1 })]
    const fetchImpl = vi.fn(async () => replies.shift() as Response)
    const { client, clock } = mk(fetchImpl, { backoffMs: [5000, 15000, 45000] })
    await expect(client.get('/x')).resolves.toEqual({ ok: 1 })
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(clock.pauses).toEqual([5000, 15000])
  })

  it('does not retry a 422 and keeps the parsed error body', async () => {
    const fetchImpl = vi.fn(async () =>
      json(422, { message: 'The source uuid has already been taken.' }),
    )
    const { client } = mk(fetchImpl)
    const err = (await client.post('/order', {}).catch((e: unknown) => e)) as KeycrmError
    expect(err).toBeInstanceOf(KeycrmError)
    expect(err.status).toBe(422)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(isSourceUuidTaken(err)).toBe(true)
  })

  it('gives up after the retry budget', async () => {
    const fetchImpl = vi.fn(async () => json(503, {}))
    const { client } = mk(fetchImpl)
    await expect(client.get('/x', undefined, { retries: 2 })).rejects.toMatchObject({ status: 503 })
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('a read-only client refuses writes without calling KeyCRM', async () => {
    const fetchImpl = vi.fn(async () => json(200, {}))
    const { client } = mk(fetchImpl, { readOnly: true })
    await expect(client.post('/order', {})).rejects.toBeInstanceOf(KeycrmReadOnlyError)
    await expect(client.put('/offers/stocks', {})).rejects.toBeInstanceOf(KeycrmReadOnlyError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('error text is redacted of buyer data', async () => {
    const fetchImpl = vi.fn(async () =>
      json(422, { message: 'bad buyer.email ivan@example.com phone +380 67 123 45 67' }),
    )
    const { client } = mk(fetchImpl)
    const err = (await client.post('/order', {}).catch((e) => e)) as Error
    expect(err.message).not.toContain('ivan@example.com')
    expect(err.message).not.toContain('123 45 67')
  })

  it('finds an order by source_uuid (spec example shape)', async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, {
        total: 1,
        current_page: 1,
        per_page: 1,
        data: [{ id: 2409, source_uuid: 'DLS-100010', source_id: 5, status_id: 1 }],
      }),
    )
    const { client } = mk(fetchImpl)
    const o = await findOrderBySourceUuid(client, 'DLS-100010', 5)
    expect(o?.id).toBe(2409)
    expect(String((fetchImpl.mock.calls as unknown as [string][])[0]?.[0])).toContain(
      'filter[source_uuid]=DLS-100010&filter[source_id]=5',
    )
  })
})

describe('helpers', () => {
  it('buildQuery skips undefined', () => {
    expect(buildQuery({ a: 1, b: undefined, filter: { x: 'y' } })).toBe('a=1&filter[x]=y')
  })
  it('redact', () => {
    expect(redact('a@b.co +380671234567')).toBe('[email] [phone]')
  })
})
