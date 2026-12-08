import { describe, expect, it, vi } from 'vitest'

// byBranchNumber lives in the registry, which imports the Payload client.
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => ({}) }))

import { byBranchNumber } from '@/integrations/shipping'
import { warehousesOfKind } from '@/integrations/shipping/normalize'

import { mapNpWarehouse, type NpWarehouse } from './index'

/**
 * Live getWarehouses, Запоріжжя, 08.12 (walk 19a): three points of every
 * (TypeOfWarehouse, CategoryOfWarehouse) pair, in NP's order. Whole city:
 * {'Branch': 70, 'DropOff': 46, 'Postomat': 975}.
 */
const ZP: NpWarehouse[] = [
  {
    Ref: '7b422fbf-e1b8-11e3-8c4a-0050568002cf',
    Description: 'Відділення №1: вул. Фортечна, 2в (Набережна магістраль)',
    Number: '1',
    CategoryOfWarehouse: 'Branch',
  },
  {
    Ref: '7b422fb8-e1b8-11e3-8c4a-0050568002cf',
    Description: 'Відділення №2: вул. Карпенка-Карого, 47',
    Number: '2',
    CategoryOfWarehouse: 'Branch',
  },
  {
    Ref: '47402ebd-e1c2-11e3-8c4a-0050568002cf',
    Description: 'Відділення №3: вул. Айвазовського, 9 (правий берег)',
    Number: '3',
    CategoryOfWarehouse: 'Branch',
  },
  {
    Ref: '511fcfdd-e1c2-11e3-8c4a-0050568002cf',
    Description: 'Відділення №4 (до 30 кг на одне місце): просп. Соборний, 141',
    Number: '4',
    CategoryOfWarehouse: 'Branch',
  },
  {
    Ref: '16922899-e1c2-11e3-8c4a-0050568002cf',
    Description: 'Відділення №5 (до 30 кг на одне місце): вул. Гоголя, 163',
    Number: '5',
    CategoryOfWarehouse: 'Branch',
  },
  {
    Ref: '1ec09d1a-e1c2-11e3-8c4a-0050568002cf',
    Description: 'Відділення №6 (до 30 кг на одне місце): просп. Ювілейний, 12',
    Number: '6',
    CategoryOfWarehouse: 'Branch',
  },
  {
    Ref: '53e8af57-e8a6-11ed-9eb1-d4f5ef0df2b8',
    Description: 'Пункт №973 (до 10 кг): просп. Соборний, 147 (маг. MOYO)',
    Number: '973',
    CategoryOfWarehouse: 'DropOff',
  },
  {
    Ref: 'b841f662-81bf-11eb-ae86-b8830365bd14',
    Description:
      'Поштомат "Нова Пошта" №1046: вул. Дмитра Вишневецького, 8, під\'їзд №2 (ТІЛЬКИ ДЛЯ МЕШКАНЦІВ)',
    Number: '1046',
    CategoryOfWarehouse: 'Postomat',
  },
  {
    Ref: 'dce9579c-81bf-11eb-ae86-b8830365bd14',
    Description:
      'Поштомат "Нова Пошта" №1048: вул. Сергія Синенка, 75, під\'їзд №2 (ТІЛЬКИ ДЛЯ МЕШКАНЦІВ)',
    Number: '1048',
    CategoryOfWarehouse: 'Postomat',
  },
  {
    Ref: '01614550-81c0-11eb-ae86-b8830365bd14',
    Description:
      'Поштомат "Нова Пошта" №1050: вул. Сергія Синенка, 75, під\'їзд №4 (ТІЛЬКИ ДЛЯ МЕШКАНЦІВ)',
    Number: '1050',
    CategoryOfWarehouse: 'Postomat',
  },
  {
    Ref: '4ae161dd-f0d5-11ed-9eb1-d4f5ef0df2b8',
    Description: 'Пункт №10056 (до 10 кг): вул. Південне шосе, 75 (АЗК БРСМ)',
    Number: '10056',
    CategoryOfWarehouse: 'DropOff',
  },
  {
    Ref: '4ae397b2-f0d5-11ed-9eb1-d4f5ef0df2b8',
    Description: 'Пункт №10057 (до 10 кг): вул. Рельєфна, 14б (АЗК БРСМ)',
    Number: '10057',
    CategoryOfWarehouse: 'DropOff',
  },
]

const list = ZP.map(mapNpWarehouse).sort(byBranchNumber)

describe('parcel lockers (walk 19a, owner 08.12)', () => {
  it('«на відділення»: no lockers, branches and drop-off points kept, number order', () => {
    const got = warehousesOfKind(list, 'branch')
    expect(got.some((w) => w.name.startsWith('Поштомат'))).toBe(false)
    const keep = ZP.filter((w) => w.CategoryOfWarehouse !== 'Postomat').map((w) => w.Ref)
    expect(got.map((w) => w.ref).sort()).toEqual([...keep].sort())
    const nums = got.map((w) => Number(w.number))
    expect(nums).toEqual([...nums].sort((a, b) => a - b))
  })

  it('«на поштомат»: lockers only, number order', () => {
    const got = warehousesOfKind(list, 'postomat')
    expect(got.length).toBeGreaterThan(0)
    expect(got.every((w) => w.name.startsWith('Поштомат'))).toBe(true)
    const nums = got.map((w) => Number(w.number))
    expect(nums).toEqual([...nums].sort((a, b) => a - b))
  })

  it('the flag comes from CategoryOfWarehouse only', () => {
    expect(
      mapNpWarehouse({ Ref: 'a', Description: 'Поштомат №1', CategoryOfWarehouse: 'Postomat' }),
    ).toEqual({
      ref: 'a',
      name: 'Поштомат №1',
      number: undefined,
      postomat: true,
    })
    expect(
      mapNpWarehouse({ Ref: 'b', Description: 'Пункт №2', CategoryOfWarehouse: 'DropOff' }),
    ).not.toHaveProperty('postomat')
  })
})
