import { describe, expect, it, vi } from 'vitest'

import { novaposhta, orderNpCities, type NpCity } from './index'

/** Live getCities answer to «дні» (Limit 30), 08.12 — NP's own order. */
const DNI: NpCity[] = [
  {
    Ref: 'eb54475c-e5e4-11e9-b48a-005056b24375',
    Description: 'Дніпрельстан',
    AreaDescription: 'Запорізька',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: 'db5c88f0-391c-11dd-90d9-001a92567626',
    Description: 'Дніпро',
    AreaDescription: 'Дніпропетровська',
    SettlementTypeDescription: 'місто',
  },
  {
    Ref: '69c882f8-955f-11f1-9dff-8c8474c74d21',
    Description: 'Дніпрове',
    AreaDescription: 'Дніпропетровська',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: 'd61bfac8-1aae-11ea-8c15-0025b502a06e',
    Description: 'Дніпровка (Вільнянський р-н.)',
    AreaDescription: 'Запорізька',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: 'ed5ca607-b33f-11e3-9fa0-0050568002cf',
    Description: 'Дніпровка (Запорізька обл.)',
    AreaDescription: 'Запорізька',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: '18d78525-3d51-11f1-9dff-8c8474c74d21',
    Description: "Дніпровокам'янка",
    AreaDescription: 'Дніпропетровська',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: '46213fdf-45ef-11e2-889f-001631fa0467',
    Description: 'Дніпровське',
    AreaDescription: 'Дніпропетровська',
    SettlementTypeDescription: 'селище міського типу',
  },
  {
    Ref: 'b07122c0-f407-11e9-91ff-0025b501a04b',
    Description: 'Дніпровське (Херсонська обл.)',
    AreaDescription: 'Херсонська',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: 'b16859ff-4625-11ec-80fb-b8830365bd04',
    Description: 'Дніпровське (Чернігівський р-н)',
    AreaDescription: 'Чернігівська',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: 'dac09f79-7708-11e1-8934-0026b97ed48a',
    Description: 'Дніпрорудне',
    AreaDescription: 'Запорізька',
    SettlementTypeDescription: 'місто',
  },
  {
    Ref: 'e5598800-1cf5-11e6-971e-005056887b8d',
    Description: 'Дніпряни',
    AreaDescription: 'Херсонська',
    SettlementTypeDescription: 'селище міського типу',
  },
  {
    Ref: '39578d14-1cd2-11ef-99eb-48df37b91f4a',
    Description: 'Дністрик-Дубовий',
    AreaDescription: 'Львівська',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: '005ac620-d317-11ea-a970-b8830365ade4',
    Description: 'Дністрівка (Чернівецька обл.)',
    AreaDescription: 'Чернівецька',
    SettlementTypeDescription: 'село',
  },
  {
    Ref: 'e5206e09-cde2-11eb-80fb-b8830365bd04',
    Description: 'Дністрове',
    AreaDescription: 'Тернопільська',
    SettlementTypeDescription: 'село',
  },
]

describe('orderNpCities (walk 19, owner 08.12)', () => {
  it('«дні»: cities first (Дніпро, Дніпрорудне), then the rest alphabetically', () => {
    const names = orderNpCities(DNI).map((c) => c.Description)
    expect(names.slice(0, 2)).toEqual(['Дніпро', 'Дніпрорудне'])
    expect(names.indexOf('Дніпрельстан')).toBe(2)
    expect(names).toHaveLength(DNI.length)
    const rest = names.slice(2)
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'uk')))
  })

  it('does not mutate the input', () => {
    const copy = [...DNI]
    orderNpCities(DNI)
    expect(DNI).toEqual(copy)
  })

  it('searchCities returns the ordered list (Дніпро first for «дне»)', async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: DNI, errors: [] }),
          text: async () => '',
        }) as unknown as Response,
    )
    const cities = await novaposhta.searchCities('дне', { apiKey: '', fetchImpl })
    expect(cities[0]).toEqual({ ref: DNI[1].Ref, name: 'Дніпро', area: 'Дніпропетровська' })
  })
})
