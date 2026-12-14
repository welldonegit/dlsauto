import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Owner 14.12 (batch 26 close): the API creation of KeyCRM cards (26.5) is
 * postponed — the Р84 worker never creates a card, even with
 * `feeds.keycrm.autoTransfer = true` stored in the database. Linking by sku
 * works as before.
 */

const findGlobal = vi.fn(async () => ({ keycrm: { autoTransfer: true } }))
const poolQuery = vi.fn(async () => ({ rows: [], rowCount: 0 }))
const fakePayload = { findGlobal, db: { pool: { query: poolQuery, connect: vi.fn() } } }
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => fakePayload }))
vi.mock('@/lib/keycrm/revalidate', () => ({ revalidateFromWorker: vi.fn() }))

// KeyCRM: `GET /offers` knows only A-1; any POST (POST /products/import) or PUT
// (PUT /offers/stocks) would be a creation.
const get = vi.fn(async (path: string) => {
  if (path !== '/offers') throw new Error(`unexpected GET ${path}`)
  return {
    data: [{ id: 501, product_id: 51, sku: 'A-1', product: { id: 51 } }],
    total: 1,
    current_page: 1,
    per_page: 50,
  }
})
const post = vi.fn()
const put = vi.fn()
vi.mock('@/integrations/keycrm', async (orig) => ({
  ...(await orig<typeof import('@/integrations/keycrm')>()),
  createKeycrmClient: () => ({ get, post, put }),
}))

const candidate = (id: number, sku: string) => ({
  id,
  sku,
  quantity: 1,
  inReserve: 0,
  lifecycle: 'awaiting_keycrm',
  needsReview: false,
  keycrmOfferId: null,
  keycrmIssue: null,
})
const linkVerdicts = vi.fn(async () => ({
  linked: ['A-1'],
  opened: ['A-1'],
  mismatches: [],
  stockWritten: [],
  manualCheck: [],
  touched: [],
}))
vi.mock('@/lib/keycrm/new-products', async (orig) => ({
  ...(await orig<typeof import('@/lib/keycrm/new-products')>()),
  loadNewCandidates: vi.fn(async () => [candidate(1, 'A-1'), candidate(2, 'B-2')]),
  linkVerdicts,
}))

const fetchSpy = vi.spyOn(globalThis, 'fetch')
const { newProductsPass } = await import('./keycrm')

describe('Р84 never creates KeyCRM cards (owner 14.12)', () => {
  beforeEach(() => {
    vi.stubEnv('KEYCRM_ENABLED', 'true')
    vi.stubEnv('KEYCRM_API_KEY', 'k')
    vi.stubEnv('KEYCRM_WAREHOUSE_ID', '7')
    vi.clearAllMocks()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('autoTransfer = true in the database: B-2 (not in KeyCRM) is not created; A-1 is linked', async () => {
    const r = await newProductsPass()
    expect(r.created).toBe(0)
    expect(post).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()

    expect(r.linked).toBe(1)
    expect(r.opened).toBe(1)
    const verdicts = (linkVerdicts.mock.calls[0] as unknown[])[2] as { sku: string; kind: string }[]
    expect(verdicts).toEqual([
      expect.objectContaining({ sku: 'A-1', kind: 'link', offerId: 501 }),
      { sku: 'B-2', kind: 'missing' },
    ])
  })
})
