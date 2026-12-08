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
      expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined()
      return res([
        { id: 'c1', name: url.includes('ru-RU') ? 'Днепр' : 'Дніпро', IsWarehouse: true },
      ])
    })
    const cities = await delivery.searchCities('Дніпро', { fetchImpl })
    expect(cities).toEqual([{ ref: 'c1', name: 'Дніпро' }])
  })

  // Owner 08.12: start of the Ukrainian OR the Russian name, any case, all matches.
  const areas = (url: string) =>
    res(
      url.includes('ru-RU')
        ? [
            { id: 'bd', name: 'Белгород-Днестровский' },
            { id: 'd', name: 'Днепр' },
            { id: 'z', name: 'Запорожье' },
            { id: 'k', name: 'Киев' },
            { id: 'p', name: 'Подгородное' },
          ]
        : [
            { id: 'bd', name: 'Білгород-Дністровський' },
            { id: 'd', name: 'Дніпро' },
            { id: 'z', name: 'Запоріжжя' },
            { id: 'k', name: 'Київ' },
            { id: 'p', name: 'Підгородне' },
          ],
    )
  it.each([
    ['дні', ['Дніпро']],
    ['дне', ['Дніпро']],
    ['ДНЕПР', ['Дніпро']],
    ['  запор ', ['Запоріжжя']],
    ['Запорожье', ['Запоріжжя']],
    ['киев', ['Київ']],
    ['Київ', ['Київ']],
  ])('finds %s by name start (uk or ru)', async (q, names) => {
    const cities = await delivery.searchCities(q, {
      fetchImpl: vi.fn(async (u: string) => areas(u)),
    })
    expect(cities.map((c) => c.name)).toEqual(names)
  })

  it('needs three characters', async () => {
    const fetchImpl = vi.fn(async (u: string) => areas(u))
    expect(await delivery.searchCities('дн', { fetchImpl })).toEqual([])
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('throws on status false (not "nothing found")', async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ status: false }),
          text: async () => '',
        }) as unknown as Response,
    )
    await expect(delivery.searchCities('дніпро', { fetchImpl })).rejects.toThrow()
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
    expect((await delivery.getWarehouses('c1', '№1', { fetchImpl })).map((w) => w.ref)).toEqual([
      'w1',
    ])
    expect(
      (await delivery.getWarehouses('c1', 'ПЕРЕМОГИ', { fetchImpl })).map((w) => w.ref),
    ).toEqual(['w2'])
  })

  it('returns [] without a city ref', async () => {
    expect(await delivery.getWarehouses('')).toEqual([])
  })
})
