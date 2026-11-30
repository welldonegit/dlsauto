import { createSign, generateKeyPairSync } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { createInvoice, verifyWebhookSignature } from './index'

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
