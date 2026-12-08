import { describe, expect, it, vi } from 'vitest'

import { novaposhta } from './index'

function npRes(data: unknown[]): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ success: true, data, errors: [], warnings: [], info: {} }),
    text: async () => '',
  } as unknown as Response
}

describe('novaposhta', () => {
  it('is always configured (public reference dictionaries, key optional)', () => {
    expect(novaposhta.isConfigured({ apiKey: '' })).toBe(true)
    expect(novaposhta.isConfigured({ apiKey: 'k' })).toBe(true)
  })

  it('returns [] for a short query', async () => {
    expect(await novaposhta.searchCities('д', { apiKey: 'k' })).toEqual([])
  })

  it('searches with an empty key (reference method is public)', async () => {
    const fetchImpl = vi.fn(async (_u: string, init?: RequestInit) => {
      expect(JSON.parse(init?.body as string).apiKey).toBe('')
      return npRes([{ Ref: 'c1', Description: 'Дніпро' }])
    })
    const cities = await novaposhta.searchCities('Дніпро', { apiKey: '', fetchImpl })
    expect(cities).toEqual([{ ref: 'c1', name: 'Дніпро', area: undefined }])
  })

  it('maps getCities into ShippingCity[]', async () => {
    const fetchImpl = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string)
      expect(body.apiKey).toBe('key')
      expect(body.calledMethod).toBe('getCities')
      expect(body.methodProperties.FindByString).toBe('Дніпро')
      return npRes([{ Ref: 'c1', Description: 'Дніпро', AreaDescription: 'Дніпропетровська' }])
    })
    const cities = await novaposhta.searchCities('Дніпро', { apiKey: 'key', fetchImpl })
    expect(cities).toEqual([{ ref: 'c1', name: 'Дніпро', area: 'Дніпропетровська' }])
  })

  it('maps getWarehouses into ShippingWarehouse[]', async () => {
    const fetchImpl = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string)
      expect(body.methodProperties.CityRef).toBe('c1')
      return npRes([{ Ref: 'w1', Description: 'Відділення №1', Number: '1' }])
    })
    const whs = await novaposhta.getWarehouses('c1', 'цент', { apiKey: 'key', fetchImpl })
    expect(whs).toEqual([{ ref: 'w1', name: 'Відділення №1', number: '1' }])
  })

  it('needs three characters and asks for up to 30 settlements', async () => {
    expect(await novaposhta.searchCities('дн', { apiKey: '' })).toEqual([])
    const fetchImpl = vi.fn(async (_u: string, init?: RequestInit) => {
      const p = JSON.parse(init?.body as string).methodProperties
      expect(p).toEqual({ FindByString: 'дне', Limit: '30' })
      return npRes([
        { Ref: 'a', Description: 'Дніпрельстан' },
        { Ref: 'b', Description: 'Дніпро' },
        { Ref: 'c', Description: 'Дніпровка' },
      ])
    })
    const cities = await novaposhta.searchCities('дне', { apiKey: '', fetchImpl })
    expect(cities.map((c) => c.name)).toEqual(['Дніпрельстан', 'Дніпро', 'Дніпровка'])
  })

  it('throws when the API reports failure (not "nothing found")', async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ success: false, data: [], errors: ['bad key'] }),
          text: async () => '',
        }) as unknown as Response,
    )
    await expect(novaposhta.searchCities('Дніпро', { apiKey: 'key', fetchImpl })).rejects.toThrow(
      'bad key',
    )
  })

  it('reads every page of getWarehouses until a short one (no 500 ceiling)', async () => {
    const pages: string[] = []
    const fetchImpl = vi.fn(async (_u: string, init?: RequestInit) => {
      const p = JSON.parse(init?.body as string).methodProperties
      pages.push(p.Page)
      expect(p.Limit).toBe('2')
      const n = Number(p.Page)
      const rows = n < 3 ? [n * 2 - 1, n * 2] : [5]
      return npRes(
        rows.map((i) => ({ Ref: `w${i}`, Description: `Відділення №${i}`, Number: String(i) })),
      )
    })
    const whs = await novaposhta.getWarehouses('c1', undefined, { apiKey: '', fetchImpl, limit: 2 })
    expect(pages).toEqual(['1', '2', '3'])
    expect(whs.map((w) => w.number)).toEqual(['1', '2', '3', '4', '5'])
  })
})
