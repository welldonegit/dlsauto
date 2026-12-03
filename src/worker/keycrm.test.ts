import { afterEach, describe, expect, it, vi } from 'vitest'

const getPayloadClient = vi.fn(async () => {
  throw new Error('must not touch the DB when KeyCRM is off')
})
vi.mock('@/lib/payload', () => ({ getPayloadClient }))

const fetchSpy = vi.spyOn(globalThis, 'fetch')

const { runKeycrmNewProducts, runKeycrmOrderSync, runKeycrmReconcile } = await import('./keycrm')

describe('KeyCRM worker jobs with KEYCRM_ENABLED≠true', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each([['false'], [''], ['1']])('KEYCRM_ENABLED=%j → every job is a no-op', async (v) => {
    vi.stubEnv('KEYCRM_ENABLED', v)
    vi.stubEnv('KEYCRM_API_KEY', 'k')
    expect(await runKeycrmOrderSync()).toEqual({ sent: 0, failed: 0 })
    expect(await runKeycrmReconcile(false)).toEqual({ checked: 0, changed: 0, missing: 0 })
    expect(await runKeycrmReconcile(true)).toEqual({ checked: 0, changed: 0, missing: 0 })
    expect(await runKeycrmNewProducts()).toEqual({ linked: 0, created: 0 })
    expect(getPayloadClient).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('enabled without an API key is still off', async () => {
    vi.stubEnv('KEYCRM_ENABLED', 'true')
    vi.stubEnv('KEYCRM_API_KEY', '')
    expect(await runKeycrmOrderSync()).toEqual({ sent: 0, failed: 0 })
    expect(getPayloadClient).not.toHaveBeenCalled()
  })
})
