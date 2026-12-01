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

  it('returns [] when the API reports failure', async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ success: false, data: [], errors: ['bad key'] }),
          text: async () => '',
        }) as unknown as Response,
    )
    expect(await novaposhta.searchCities('Дніпро', { apiKey: 'key', fetchImpl })).toEqual([])
  })
})
