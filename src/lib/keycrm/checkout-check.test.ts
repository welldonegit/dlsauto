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
        { sku: 'A', qty: 1 },
        { sku: 'B', qty: 1 },
        { sku: 'C', qty: 1 },
      ],
      { client: clientWith(get), env: ON },
    )
    expect(r).toMatchObject({ checked: true, soldSkus: ['A'] })
  })

  it('uses one GET, 3 s timeout, no retries, no queue wait', async () => {
    const get = vi.fn(async () => ({ data: [] })) as unknown as KeycrmClient['get']
    await checkKeycrmAvailability([{ sku: 'A', qty: 1 }], { client: clientWith(get), env: ON })
    expect(get).toHaveBeenCalledTimes(1)
    expect(vi.mocked(get).mock.calls[0]?.[2]).toEqual({ noWait: true, retries: 0, timeoutMs: 3000 })
  })

  it('timeout / error / busy → not checked (the order goes on)', async () => {
    const get = vi.fn(async () => {
      throw new KeycrmError('GET /offers/stocks failed: AbortError')
    }) as unknown as KeycrmClient['get']
    const r = await checkKeycrmAvailability([{ sku: 'A', qty: 1 }], {
      client: clientWith(get),
      env: ON,
    })
    expect(r).toEqual({ checked: false })
  })
})
