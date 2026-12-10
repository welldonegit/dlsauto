import { describe, expect, it, vi } from 'vitest'

import { sendTelegramMessage } from './client'

const cfg = { token: '123:SECRET', chatId: '-100500' }
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('sendTelegramMessage', () => {
  it('posts HTML to sendMessage of the chat', async () => {
    const fetchImpl = vi.fn(async () => json(200, { ok: true, result: {} }))
    expect(await sendTelegramMessage(cfg, '<b>x</b>', { fetchImpl })).toEqual({ ok: true })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.telegram.org/bot123:SECRET/sendMessage')
    expect(JSON.parse(String(init.body))).toMatchObject({
      chat_id: '-100500',
      text: '<b>x</b>',
      parse_mode: 'HTML',
    })
  })
  it('429 → retry_after; the error never contains the token', async () => {
    const fetchImpl = vi.fn(async () =>
      json(429, { ok: false, description: 'Too Many Requests', parameters: { retry_after: 7 } }),
    )
    const r = await sendTelegramMessage(cfg, 'x', { fetchImpl })
    expect(r).toEqual({ ok: false, status: 429, retryAfterSec: 7, error: '429 Too Many Requests' })
    expect(JSON.stringify(r)).not.toContain('SECRET')
  })
  it('network error → no status', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('getaddrinfo api.telegram.org/bot123:SECRET')
    })
    const r = await sendTelegramMessage(cfg, 'x', { fetchImpl })
    expect(r).toEqual({ ok: false, error: 'network error' })
  })
})
