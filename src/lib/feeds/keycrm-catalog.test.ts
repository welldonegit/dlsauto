import type { Payload } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Media, Product } from '@/payload-types'

import { loadKeycrmCatalogItems } from './keycrm-catalog'

// The KeyCRM catalog file links photos by URL; KeyCRM downloads them from this
// environment's own site, so the origin must follow SITE_ENV (stage lives on
// stage.<DOMAIN>, prod on <DOMAIN>) — DEV_CONTEXT §6.

const photo = { id: 1, url: '/api/media/file/p-1.jpg', mimeType: 'image/jpeg' } as Media
const product = {
  id: 7,
  sku: 'FR-0001',
  name: 'Генератор',
  slug: 'generator',
  status: 'in_stock',
  quantity: 1,
  inReserve: 0,
  price: 1000,
  photos: [photo],
} as unknown as Product

const payload = {
  findGlobal: async () => ({}),
  find: async ({ collection }: { collection: string }) =>
    collection === 'products'
      ? { docs: [product], hasNextPage: false }
      : { docs: [], hasNextPage: false },
} as unknown as Payload

async function firstPhoto(): Promise<string | undefined> {
  const [item] = await loadKeycrmCatalogItems(payload)
  return item?.photoUrls[0]
}

describe('KeyCRM catalog photo links follow the environment origin', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('stage → https://stage.<DOMAIN>/', async () => {
    vi.stubEnv('DOMAIN', 'dls.example')
    vi.stubEnv('SITE_ENV', 'staging')
    expect(await firstPhoto()).toBe('https://stage.dls.example/api/media/file/p-1.jpg')
  })

  it('prod → https://<DOMAIN>/', async () => {
    vi.stubEnv('DOMAIN', 'dls.example')
    vi.stubEnv('SITE_ENV', 'production')
    expect(await firstPhoto()).toBe('https://dls.example/api/media/file/p-1.jpg')
  })
})
