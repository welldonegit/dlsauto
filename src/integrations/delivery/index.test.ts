import { describe, expect, it, vi } from 'vitest'

import { delivery } from './index'

function res(data: unknown[]): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ status: true, data }),
    text: async () => '',
  } as unknown as Response
}

describe('delivery', () => {
  it('is always configured (public catalog needs no key)', () => {
    expect(delivery.isConfigured({ apiKey: '' })).toBe(true)
    expect(delivery.isConfigured({ apiKey: 'k' })).toBe(true)
  })

  it('returns [] for a short query', async () => {
    expect(await delivery.searchCities('д')).toEqual([])
  })

  it('maps cities from GetAreasList (keyless)', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('/Public/GetAreasList')
      expect(url).toContain('cityName=')
      expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined()
      return res([{ id: 'c1', name: 'Дніпро', IsWarehouse: true }])
    })
    const cities = await delivery.searchCities('Дніпро', { fetchImpl })
    expect(cities).toEqual([{ ref: 'c1', name: 'Дніпро' }])
  })

  it('maps warehouses from GetWarehousesList and filters by query', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain('/Public/GetWarehousesList')
      expect(url).toContain('CityId=c1')
      return res([
        { id: 'w1', name: 'Відділення Центр', address: 'вул. Центральна, 1', Number: '1' },
        { id: 'w2', name: 'Відділення Перемоги', address: 'вул. Перемоги, 5' },
      ])
    })
    const whs = await delivery.getWarehouses('c1', 'центр', { fetchImpl })
    expect(whs).toEqual([{ ref: 'w1', name: 'Відділення Центр, вул. Центральна, 1', number: '1' }])
  })

  it('returns [] without a city ref', async () => {
    expect(await delivery.getWarehouses('')).toEqual([])
  })
})
