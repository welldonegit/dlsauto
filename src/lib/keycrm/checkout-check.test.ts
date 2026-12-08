import { describe, expect, it, vi } from 'vitest'

import type { KeycrmClient } from '@/integrations/keycrm'
import { KeycrmError } from '@/integrations/keycrm'

import { checkKeycrmAvailability } from './checkout-check'

const ON = { KEYCRM_ENABLED: 'true', KEYCRM_API_KEY: 'k' } as unknown as NodeJS.ProcessEnv

const clientWith = (get: KeycrmClient['get']): KeycrmClient => ({
  get,
  post: vi.fn(),
  put: vi.fn(),
})

describe('checkKeycrmAvailability', () => {
  it('KeyCRM off → not checked, no request', async () => {
    const get = vi.fn()
    const r = await checkKeycrmAvailability([{ sku: 'A', qty: 1 }], {
      client: clientWith(get),
      env: { KEYCRM_ENABLED: 'false', KEYCRM_API_KEY: 'k' } as unknown as NodeJS.ProcessEnv,
    })
    expect(r).toEqual({ checked: false })
    expect(get).not.toHaveBeenCalled()
  })

  it('available < qty → sold; unknown sku → not sold', async () => {
    const get = vi.fn(async () => ({
      data: [
        { id: 1, sku: 'A', quantity: 1, reserve: 1 },
        { id: 2, sku: 'B', quantity: 2, reserve: 0 },
      ],
    })) as unknown as KeycrmClient['get']
    const r = await checkKeycrmAvailability(
      [
        { sku: 'A', qty: 1, offerId: 1 },
        { sku: 'B', qty: 1, offerId: 2 },
        { sku: 'C', qty: 1, offerId: 3 },
      ],
      { client: clientWith(get), env: ON },
    )
    expect(r).toMatchObject({ checked: true, soldSkus: ['A'] })
  })

  it('uses one GET, 3 s timeout, no retries, no queue wait', async () => {
    const get = vi.fn(async () => ({ data: [] })) as unknown as KeycrmClient['get']
    await checkKeycrmAvailability([{ sku: 'A', qty: 1, offerId: 1 }], {
      client: clientWith(get),
      env: ON,
    })
    expect(get).toHaveBeenCalledTimes(1)
    expect(vi.mocked(get).mock.calls[0]?.[2]).toEqual({ noWait: true, retries: 0, timeoutMs: 3000 })
  })

  it('timeout / error / busy → not checked (the order goes on)', async () => {
    const get = vi.fn(async () => {
      throw new KeycrmError('GET /offers/stocks failed: AbortError')
    }) as unknown as KeycrmClient['get']
    const r = await checkKeycrmAvailability([{ sku: 'A', qty: 1, offerId: 1 }], {
      client: clientWith(get),
      env: ON,
    })
    expect(r).toEqual({ checked: false })
  })

  it('unlinked parts (no keycrmOfferId) are not asked about; none linked → no request', async () => {
    const get = vi.fn(async () => ({
      data: [{ id: 1, sku: 'A', quantity: 0, reserve: 0 }],
    })) as unknown as KeycrmClient['get']
    const none = await checkKeycrmAvailability(
      [
        { sku: 'X', qty: 1 },
        { sku: 'Y', qty: 1, offerId: null },
      ],
      { client: clientWith(get), env: ON },
    )
    expect(none).toEqual({ checked: false })
    expect(get).not.toHaveBeenCalled()

    const mixed = await checkKeycrmAvailability(
      [
        { sku: 'A', qty: 1, offerId: 1 },
        { sku: 'X', qty: 1 },
      ],
      { client: clientWith(get), env: ON },
    )
    expect(get).toHaveBeenCalledTimes(1)
    const query = JSON.stringify(vi.mocked(get).mock.calls[0]?.[1])
    expect(query).toContain('A')
    expect(query).not.toContain('X')
    expect(mixed).toMatchObject({ checked: true, soldSkus: ['A'] })
  })

  it('KeyCRM rows match cart lines by exact sku, not by substring', async () => {
    // The filter may answer a longer sku that contains ours (ACT06-00010 ⊃ ACT06-0001).
    const get = vi.fn(async () => ({
      data: [{ id: 9, sku: 'ACT06-00010', quantity: 0, reserve: 0 }],
    })) as unknown as KeycrmClient['get']
    const r = await checkKeycrmAvailability([{ sku: 'ACT06-0001', qty: 1, offerId: 1 }], {
      client: clientWith(get),
      env: ON,
    })
    expect(r).toMatchObject({ checked: true, soldSkus: [] })
  })
})
