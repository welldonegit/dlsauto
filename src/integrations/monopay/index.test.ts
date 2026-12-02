import { createSign, generateKeyPairSync } from 'node:crypto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetClientState,
  createInvoice,
  MonopayRateLimitedError,
  type PubKeyStore,
  verifyWebhookSignature,
  verifyWebhookWithRefresh,
} from './index'

beforeEach(() => __resetClientState())

describe('monopay.createInvoice', () => {
  it('converts UAH to kopecks and sends the token header', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('/invoice/create')
      expect((init?.headers as Record<string, string>)['X-Token']).toBe('tkn')
      const body = JSON.parse(init?.body as string)
      expect(body.amount).toBe(55890) // 558.90 UAH → kopecks
      expect(body.ccy).toBe(980)
      expect(body.merchantPaymInfo.reference).toBe('DLS-1001')
      return {
        ok: true,
        status: 200,
        json: async () => ({ invoiceId: 'inv1', pageUrl: 'https://pay/inv1' }),
        text: async () => '',
      } as unknown as Response
    })
    const out = await createInvoice(
      { amount: 558.9, reference: 'DLS-1001', destination: 'Замовлення' },
      { token: 'tkn', fetchImpl },
    )
    expect(out).toEqual({ invoiceId: 'inv1', pageUrl: 'https://pay/inv1' })
  })
})

describe('monopay.verifyWebhookSignature', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const pubB64 = Buffer.from(pubPem).toString('base64')
  const body = JSON.stringify({ invoiceId: 'inv1', status: 'success' })

  function sign(payload: string): string {
    const s = createSign('SHA256')
    s.update(payload)
    s.end()
    return s.sign(privateKey).toString('base64')
  }

  it('accepts a valid signature', () => {
    expect(verifyWebhookSignature(body, sign(body), pubB64)).toBe(true)
  })

  it('rejects a tampered body', () => {
    const sig = sign(body)
    expect(verifyWebhookSignature(body + ' ', sig, pubB64)).toBe(false)
  })

  it('rejects a missing signature or key', () => {
    expect(verifyWebhookSignature(body, '', pubB64)).toBe(false)
    expect(verifyWebhookSignature(body, sign(body), '')).toBe(false)
  })

  it('never throws on garbage input', () => {
    expect(verifyWebhookSignature(body, 'not-base64!!', pubB64)).toBe(false)
  })
})

// Test group 3 (prompt §Проверка): a storm of invalid signatures triggers at
// most ONE public-key fetch (§5 — refetch only on failure, ≤ 1 / 10 min).
describe('monopay public-key refresh storm', () => {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pubB64 = Buffer.from(publicKey.export({ type: 'spki', format: 'pem' }).toString()).toString(
    'base64',
  )

  it('25 bad-signature webhooks fetch the key only once', async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ key: pubB64 }),
          text: async () => '',
        }) as unknown as Response,
    )
    let stored: { key?: string | null; fetchedAt?: string | null } = { key: null, fetchedAt: null }
    const store: PubKeyStore = {
      getKey: async () => stored,
      setKey: async (key, fetchedAt) => {
        stored = { key, fetchedAt }
      },
    }
    const now = 1_700_000_000_000 // fixed clock: all webhooks fall inside one 10-min window
    for (let i = 0; i < 25; i += 1) {
      const ok = await verifyWebhookWithRefresh(
        '{"invoiceId":"inv1","status":"success"}',
        'bad-signature',
        store,
        { fetchImpl, now, token: 'tkn' },
      )
      expect(ok).toBe(false)
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

// Test group 4 (prompt §Проверка): a 429 stops further calls — no auto-retry,
// and the process cooldown short-circuits subsequent requests (§6).
describe('monopay 429 halts calls', () => {
  it('a single 429 is not retried and blocks the next calls', async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: false,
          status: 429,
          json: async () => ({}),
          text: async () => 'too many requests',
        }) as unknown as Response,
    )
    await expect(
      createInvoice({ amount: 100, reference: 'DLS-1' }, { token: 't', fetchImpl }),
    ).rejects.toBeInstanceOf(MonopayRateLimitedError)
    await expect(
      createInvoice({ amount: 100, reference: 'DLS-2' }, { token: 't', fetchImpl }),
    ).rejects.toBeInstanceOf(MonopayRateLimitedError)
    await expect(
      createInvoice({ amount: 100, reference: 'DLS-3' }, { token: 't', fetchImpl }),
    ).rejects.toBeInstanceOf(MonopayRateLimitedError)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
