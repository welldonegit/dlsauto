import { beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory stand-in for the `shipping-cache` collection.
const rows = new Map<string, { id: number; key: string; data: unknown; fetchedAt: string }>()
vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => ({
    find: async ({ where }: { where: { key: { equals: string } } }) => {
      const r = rows.get(where.key.equals)
      return { docs: r ? [r] : [] }
    },
    create: async ({ data }: { data: { key: string; data: unknown; fetchedAt: string } }) => {
      rows.set(data.key, { id: rows.size + 1, ...data })
    },
    update: async ({ data }: { data: { key: string; data: unknown; fetchedAt: string } }) => {
      const r = rows.get(data.key)!
      rows.set(data.key, { ...r, ...data })
    },
  }),
}))

const np = vi.hoisted(() => ({ searchCities: vi.fn(), getWarehouses: vi.fn() }))
vi.mock('@/integrations/novaposhta', () => ({
  novaposhta: { id: 'np', isConfigured: () => true, ...np },
}))
vi.mock('@/integrations/delivery', () => ({
  delivery: {
    id: 'delivery',
    isConfigured: () => true,
    searchCities: vi.fn(),
    getWarehouses: vi.fn(),
  },
}))

import { getWarehousesCached, searchCitiesCached } from './index'

beforeEach(() => {
  rows.clear()
  np.searchCities.mockReset()
  np.getWarehouses.mockReset()
})

describe('searchCitiesCached (owner 08.12)', () => {
  it('starts from three characters', async () => {
    expect(await searchCitiesCached('np', 'дн')).toEqual([])
    expect(np.searchCities).not.toHaveBeenCalled()
  })

  it('sends the normalized query and returns every match', async () => {
    const all = [
      { ref: 'a', name: 'Дніпрельстан' },
      { ref: 'b', name: 'Дніпро' },
      { ref: 'c', name: 'Дніпровка' },
    ]
    np.searchCities.mockResolvedValue(all)
    expect(await searchCitiesCached('np', '  ДНЕ ')).toEqual(all)
    expect(np.searchCities).toHaveBeenCalledWith('дне')
  })

  it('does not store a carrier failure as an empty answer', async () => {
    np.searchCities.mockRejectedValueOnce(new Error('To many requests'))
    expect(await searchCitiesCached('np', 'дні')).toEqual([])
    expect(rows.size).toBe(0)
    np.searchCities.mockResolvedValueOnce([{ ref: 'b', name: 'Дніпро' }])
    expect(await searchCitiesCached('np', 'дні')).toEqual([{ ref: 'b', name: 'Дніпро' }])
  })

  it('ignores rows of the old key space (may hold stored failures)', async () => {
    rows.set('np:cities:дні', {
      id: 1,
      key: 'np:cities:дні',
      data: [],
      fetchedAt: new Date().toISOString(),
    })
    np.searchCities.mockResolvedValue([{ ref: 'b', name: 'Дніпро' }])
    expect(await searchCitiesCached('np', 'дні')).toEqual([{ ref: 'b', name: 'Дніпро' }])
  })
})

describe('getWarehousesCached filter (owner 08.12)', () => {
  const whs = [
    { ref: '1', name: 'Відділення №1 (до 30 кг): вул. Центральна, 12', number: '1' },
    { ref: '12', name: 'Відділення №12 (до 30 кг): просп. Яворницького, 5', number: '12' },
    { ref: '120', name: 'Поштомат №120: вул. Набережна, 3', number: '120' },
  ]
  it.each([
    ['12', ['12']],
    ['№12', ['12']],
    ['№ 12', ['12']],
    ['центральна', ['1']],
    ['ЯВОРНИЦЬКОГО', ['12']],
    ['  набережна  3', ['120']],
    ['поштомат', ['120']],
  ])('%s', async (q, refs) => {
    np.getWarehouses.mockResolvedValue(whs)
    const got = await getWarehousesCached('np', 'city', q)
    expect(got.map((w) => w.ref)).toEqual(refs)
  })
})
