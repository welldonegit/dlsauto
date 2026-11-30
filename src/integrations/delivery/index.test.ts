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
  it('is not configured without a key', () => {
    expect(delivery.isConfigured({ apiKey: '' })).toBe(false)
    expect(delivery.isConfigured({ apiKey: 'k' })).toBe(true)
  })

  it('maps cities and carries the auth header', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('GetCitiesList')
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer key')
      return res([{ id: '1', name: 'Дніпро' }])
    })
    const cities = await delivery.searchCities('Дніпро', { apiKey: 'key', fetchImpl })
    expect(cities).toEqual([{ ref: '1', name: 'Дніпро', area: undefined }])
  })

  it('maps warehouses and filters by query', async () => {
    const fetchImpl = vi.fn(async () =>
      res([
        { id: 'w1', name: 'Відділення №1 Центральна' },
        { id: 'w2', name: 'Відділення №2 Перемоги' },
      ]),
    )
    const whs = await delivery.getWarehouses('1', 'центр', { apiKey: 'key', fetchImpl })
    expect(whs).toEqual([{ ref: 'w1', name: 'Відділення №1 Центральна', number: undefined }])
  })

  it('returns [] without a key', async () => {
    expect(await delivery.searchCities('Дніпро', { apiKey: '' })).toEqual([])
    expect(await delivery.getWarehouses('1', undefined, { apiKey: '' })).toEqual([])
  })
})
