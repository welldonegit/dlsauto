import { readFileSync } from 'fs'

import { describe, expect, it } from 'vitest'

import { readWorkbook } from '@/integrations/prom/xlsx'
import { buildXlsx } from '@/lib/xlsx/write'

import {
  KEYCRM_CATALOG_HEADERS,
  KeycrmCatalogNameError,
  keycrmCatalogRows,
  keycrmCategory,
  type KeycrmCatalogItem,
} from './catalog'

const FR06: KeycrmCatalogItem = {
  sku: 'FR06-0002',
  name: 'Турбіна Ford Ranger 2.5 DiTC 16V / Mazda BT-50 2006–2012 4943873',
  description: 'Турбіна для Ford Ranger 2006–2012. Артикул: FR06-0002.',
  category: 'Навісні агрегати',
  partType: 'Турбіна',
  photoUrls: [
    'https://dlsauto.example/api/media/file/prom-2709167861-0.jpg',
    'https://dlsauto.example/api/media/file/prom-2709167861-1.jpg',
  ],
  price: 5589,
}

describe('KeyCRM catalog file (STAGE_FEEDS_1, FEEDS_MAPPING §2.1)', () => {
  it('columns follow KeyCRM’s example file, without «Товари: ID»', () => {
    const example = readWorkbook(readFileSync('docs/integrations/keycrm/key-crm-example.xlsx'))
    const header = example[0].rows[0].filter(Boolean)
    expect([...KEYCRM_CATALOG_HEADERS]).toEqual(header)
    expect(KEYCRM_CATALOG_HEADERS).not.toContain('Товари: ID')
  })

  it('maps a product onto the columns', () => {
    const [head, row] = keycrmCatalogRows([FR06])
    const get = (h: string) => row[head.indexOf(h)]
    expect(get('Назва')).toBe(`${FR06.name} — FR06-0002`)
    expect(get('Опис')).toBe(FR06.description)
    expect(get('Валюта')).toBe('UAH')
    expect(get('Одиниці виміру')).toBe('шт')
    expect(get('Категорія')).toBe('Навісні агрегати;Турбіна')
    expect(get('Зображення товару')).toBe(FR06.photoUrls.join(','))
    expect(get('Артикул')).toBe('FR06-0002')
    expect(get('Вартість')).toBe(5589)
    for (const h of ['Вага', 'Штрих-код', 'Закупівельна вартість', 'Властивість 1']) {
      expect(get(h)).toBeNull()
    }
  })

  it('category keeps two levels; a stray «;» cannot add a level', () => {
    expect(keycrmCategory('Шини та диски', 'Диски')).toBe('Шини та диски;Диски')
    expect(keycrmCategory('A;B', 'C')).toBe('A,B;C')
    expect(keycrmCategory('Інше', '')).toBe('Інше')
  })

  it('the written .xlsx reads back with the same cells', () => {
    const rows = keycrmCatalogRows([FR06, { ...FR06, sku: 'TD-0006', photoUrls: [], price: 11000 }])
    const back = readWorkbook(buildXlsx('Товари', rows))
    expect(back).toHaveLength(1)
    expect(back[0].rows).toHaveLength(3)
    expect(back[0].rows[0]).toEqual([...KEYCRM_CATALOG_HEADERS])
    expect(back[0].rows[1][10]).toBe('FR06-0002')
    expect(back[0].rows[1][12]).toBe('5589')
    expect(back[0].rows[2][10]).toBe('TD-0006')
    expect(back[0].rows[2][5] ?? '').toBe('')
  })

  it('equal site names get distinct «Назва» (17.12: B2500-0005 merged into FR98-0117)', () => {
    const a = { ...FR06, sku: 'FR98-0117', name: 'Генератор Ford Ranger' }
    const b = { ...FR06, sku: 'B2500-0005', name: 'Генератор Ford Ranger ' }
    const [head, ...rows] = keycrmCatalogRows([a, b])
    const names = rows.map((r) => r[head.indexOf('Назва')])
    expect(names).toEqual([
      'Генератор Ford Ranger — FR98-0117',
      'Генератор Ford Ranger — B2500-0005',
    ])
    expect(new Set(names).size).toBe(rows.length)
  })

  it('refuses a file with a repeated «Назва»', () => {
    expect(() => keycrmCatalogRows([FR06, { ...FR06 }])).toThrow(KeycrmCatalogNameError)
    expect(() => keycrmCatalogRows([FR06, { ...FR06 }])).toThrow(/FR06-0002/)
  })
})
