import { describe, expect, it } from 'vitest'

import {
  SKU_MAP_HEADER,
  mergeImportRows,
  mergeRenumberRows,
  parseSkuMap,
  serializeSkuMap,
} from './sku-map'

// Mirror what each script does to the CSV: read file → parse → merge → serialize.
const runImport = (
  csv: string,
  records: { promId: string; prom_code: string; temp_sku: string }[],
) => serializeSkuMap(mergeImportRows(parseSkuMap(csv), records))
const runRenumber = (csv: string, products: { promId: string; sku: string; newSku: string }[]) =>
  serializeSkuMap(mergeRenumberRows(parseSkuMap(csv), products))

const IMPORT = [{ promId: '100', prom_code: 'ABC123', temp_sku: 'PROM-100' }]
const RENUMBER = [{ promId: '100', sku: 'PROM-100', newSku: 'FR06-0001' }]

const header = (csv: string) => csv.split('\n')[0]
const row = (csv: string) => parseSkuMap(csv).get('100')!

describe('prom-sku-map — import and renumber never clobber each other (owner 02.12)', () => {
  it('parse/serialize round-trips all four columns', () => {
    const csv = serializeSkuMap([
      { promId: '1', prom_code: 'K1', temp_sku: 'PROM-1', new_sku: 'FR06-0001' },
    ])
    expect(header(csv)).toBe('promId,prom_code,temp_sku,new_sku')
    expect(parseSkuMap(csv).get('1')).toEqual({
      promId: '1',
      prom_code: 'K1',
      temp_sku: 'PROM-1',
      new_sku: 'FR06-0001',
    })
  })

  it('reads the legacy import header (old_kod/sku), new_sku absent → empty', () => {
    const legacy = 'promId,old_kod,sku,reason,generated\n100,ABC123,PROM-100,kod_unique,false\n'
    expect(row(legacy)).toEqual({
      promId: '100',
      prom_code: 'ABC123',
      temp_sku: 'PROM-100',
      new_sku: '',
    })
  })

  it('order import → renumber: all columns present, nothing lost', () => {
    const afterImport = runImport('', IMPORT)
    expect(row(afterImport).new_sku).toBe('') // empty until renumber
    const afterRenumber = runRenumber(afterImport, RENUMBER)
    expect(header(afterRenumber)).toBe(SKU_MAP_HEADER.join(','))
    expect(row(afterRenumber)).toEqual({
      promId: '100',
      prom_code: 'ABC123', // kept from import
      temp_sku: 'PROM-100', // kept from import
      new_sku: 'FR06-0001', // filled by renumber
    })
  })

  it('order renumber → import: re-import keeps the new_sku renumber wrote', () => {
    const afterRenumber = runRenumber('', RENUMBER)
    expect(row(afterRenumber).new_sku).toBe('FR06-0001')
    const afterImport = runImport(afterRenumber, IMPORT)
    expect(row(afterImport)).toEqual({
      promId: '100',
      prom_code: 'ABC123', // import fills the code
      temp_sku: 'PROM-100',
      new_sku: 'FR06-0001', // PRESERVED — the exact bug that was reported
    })
  })

  it('a second re-import still keeps new_sku (idempotent)', () => {
    const full = runRenumber(runImport('', IMPORT), RENUMBER)
    const reimport = runImport(full, IMPORT)
    expect(row(reimport).new_sku).toBe('FR06-0001')
  })

  it('renumber with no prior map falls back to the product sku for temp_sku', () => {
    const csv = runRenumber('', [{ promId: '100', sku: 'PROM-100', newSku: 'FR06-0001' }])
    expect(row(csv).temp_sku).toBe('PROM-100')
    expect(row(csv).prom_code).toBe('')
  })
})
