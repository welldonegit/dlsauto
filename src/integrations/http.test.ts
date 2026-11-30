import { describe, expect, it, vi } from 'vitest'

import { IntegrationError, requestJson } from './http'

function jsonRes(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

describe('requestJson', () => {
  it('returns parsed JSON on success', async () => {
    const fetchImpl = vi.fn(async () => jsonRes({ hello: 'world' }))
    const out = await requestJson<{ hello: string }>('t', 'https://x', { fetchImpl })
    expect(out.hello).toBe('world')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('sends a JSON body with POST', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.method).toBe('POST')
      expect(JSON.parse(init?.body as string)).toEqual({ a: 1 })
      return jsonRes({ ok: true })
    })
    await requestJson('t', 'https://x', { method: 'POST', body: { a: 1 }, fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('retries on 5xx then succeeds', async () => {
    let n = 0
    const fetchImpl = vi.fn(async () => {
      n += 1
      return n < 3 ? jsonRes({}, 500) : jsonRes({ done: true })
    })
    const out = await requestJson<{ done: boolean }>('t', 'https://x', {
      fetchImpl,
      retries: 2,
      baseDelayMs: 0,
    })
    expect(out.done).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('does NOT retry a 4xx and throws', async () => {
    const fetchImpl = vi.fn(async () => jsonRes({ error: 'bad' }, 400))
    await expect(
      requestJson('t', 'https://x', { fetchImpl, retries: 3, baseDelayMs: 0 }),
    ).rejects.toBeInstanceOf(IntegrationError)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('gives up after exhausting retries on network errors', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNRESET')
    })
    await expect(
      requestJson('t', 'https://x', { fetchImpl, retries: 1, baseDelayMs: 0 }),
    ).rejects.toBeInstanceOf(IntegrationError)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
})
