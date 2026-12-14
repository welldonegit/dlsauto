import { existsSync, readFileSync } from 'fs'

import { describe, expect, it } from 'vitest'

import { PromExportError } from '@/integrations/prom/export-match'
import { readWorkbook } from '@/integrations/prom/xlsx'

import { buildStockLines, promStockQuantity, stockRows } from './stocks'

describe('initial KeyCRM stock from a Prom export (owner 03.12)', () => {
  it('«+» and «!» take «Кількість»; empty or 0 → 1', () => {
    expect(promStockQuantity('+', '5')).toBe(5)
    expect(promStockQuantity('!', '3')).toBe(3)
    expect(promStockQuantity('+', '')).toBe(1)
    expect(promStockQuantity('+', '0')).toBe(1)
    expect(promStockQuantity('!', '0')).toBe(1)
    expect(promStockQuantity(' + ', ' 2 ')).toBe(2)
    expect(promStockQuantity('+', '2.0')).toBe(2)
  })

  it('«-» → 0, a number (під замовлення) → 0, anything else → 0', () => {
    expect(promStockQuantity('-', '0')).toBe(0)
    expect(promStockQuantity('-', '4')).toBe(0)
    expect(promStockQuantity('2', '1')).toBe(0)
    expect(promStockQuantity('9', '')).toBe(0)
    expect(promStockQuantity('', '3')).toBe(0)
    expect(promStockQuantity('&', '3')).toBe(0)
    expect(promStockQuantity('@', '1')).toBe(0)
  })

  const header = ['Код_товару', 'Наявність', 'Кількість', 'Унікальний_ідентифікатор']
  const products = [
    { sku: 'FR06-0002', promId: '2709167861' },
    { sku: 'ND40-0003', promId: '2710386073' },
    { sku: 'TD-0006', promId: '2822272205' },
    { sku: 'NEW-0001', promId: null },
  ]

  it('matches by «Унікальний_ідентифікатор» → promId → sku and summarises', () => {
    const rows = [
      header,
      ['4943873', '+', '5', '2709167861'],
      ['38500EA500', '-', '0', '2710386073.0'],
      ['x', '+', '', '999'],
    ]
    const { lines, summary } = buildStockLines(rows, products)
    expect(lines).toEqual([
      { sku: 'FR06-0002', quantity: 5 },
      { sku: 'ND40-0003', quantity: 0 },
    ])
    expect(summary).toEqual({
      rowsTotal: 3,
      matched: 2,
      unmatchedPromIds: ['999'],
      siteNotInFile: ['NEW-0001', 'TD-0006'],
      quantitySum: 5,
      zeros: 1,
    })
    expect(stockRows(lines)).toEqual([
      ['Артикул', 'Кількість'],
      ['FR06-0002', 5],
      ['ND40-0003', 0],
    ])
  })

  it('a file without the Prom columns is rejected with a readable error', () => {
    expect(() => buildStockLines([['a', 'b']], products)).toThrow(PromExportError)
    expect(() => buildStockLines([], products)).toThrow(PromExportError)
  })

  // The client's export lives in the git-ignored docs/products/private — runs
  // locally where the file is, not in CI.
  const EXPORT = 'docs/products/private/export-products-20-11-26_15-30-47.xlsx'
  it.skipIf(!existsSync(EXPORT))(
    'on the 20.11 export: FR06-0002 → 5, ND40-0003 → 0',
    () => {
      const sheet = readWorkbook(readFileSync(EXPORT))[0]
      const { lines, summary } = buildStockLines(sheet.rows, products)
      expect(lines.find((l) => l.sku === 'FR06-0002')?.quantity).toBe(5)
      expect(lines.find((l) => l.sku === 'ND40-0003')?.quantity).toBe(0)
      expect(lines.find((l) => l.sku === 'TD-0006')?.quantity).toBe(3)
      expect(summary.rowsTotal).toBe(1407)
      // Own limit, as in prom/code-replace.test.ts: parsing the real 1 MB export
      // (~10 MB of sheet XML) is CPU-bound — ~0.8 s alone, 2–3 s in the parallel
      // full run, past the default 5 s when the machine is busier (lint, tsc).
    },
    30_000,
  )
})
