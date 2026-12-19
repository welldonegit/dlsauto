import { describe, expect, it } from 'vitest'

import { toReco } from '@/lib/reco'
import { alternatives } from '@/lib/rules'
import type { Product } from '@/payload-types'

import {
  deriveDisk,
  deriveEngine,
  deriveTire,
  diameterFromSpec,
  planSpecValues,
  type SpecRow,
} from './derive'

// Names and «Додатково» rows are the catalog's own (local base, 19.12).
const holes = (n: number, d: number): SpecRow[] => [
  { label: 'Кількість кріпильних отворів', value: String(n) },
  { label: 'Діаметр колеса/диска', value: `${d}"` },
]

describe('disk: diameter + PCD', () => {
  it('name and «Додатково» agree → both written', () => {
    expect(deriveDisk('Диски r16 6x139.7 Toyota Hilux', holes(6, 16))).toEqual({
      values: { diameter: 'R16', pcd: '6x139.7' },
      doubts: [],
    })
    expect(
      deriveDisk('Литі диски R16 5×139.7 для Kia SORENTO BL 2002-2009', holes(5, 16)).values,
    ).toEqual({ diameter: 'R16', pcd: '5x139.7' })
    expect(
      deriveDisk('Диски Р17 Jeep Grand Cherokee 5x114.3 245\\65\\17', holes(5, 17)).values,
    ).toEqual({ diameter: 'R17', pcd: '5x114.3' })
  })

  it('no R in the name → the diameter from «Додатково»', () => {
    const d = deriveDisk('Диски 6x139.7 для Ford Ranger', holes(6, 16))
    expect(d.values.diameter).toBe('R16')
  })

  it('name R17, «Додатково» 15" → doubt, no diameter', () => {
    const d = deriveDisk('Титанові диски R17 5x108 з резиною', holes(5, 15))
    expect(d.values.diameter).toBeUndefined()
    expect(d.values.pcd).toBe('5x108')
    expect(d.doubts[0].text).toMatch(/у назві R17, у «Додатково» 15"/)
  })

  it('PCD holes ≠ «Кількість кріпильних отворів» → doubt, no PCD', () => {
    const d = deriveDisk('Литі диски R16 6x139.7 для Mitsubishi PAJERO-SPORT', holes(5, 16))
    expect(d.values).toEqual({ diameter: 'R16' })
    expect(d.doubts[0].text).toMatch(/отворів 5/)
  })

  it('«6x139» is not a standard circle → doubt; no PCD in the name → doubt', () => {
    expect(deriveDisk('Диски 6x139 для Ford Ranger', holes(6, 16)).doubts[0].text).toMatch(
      /нестандартне/,
    )
    expect(deriveDisk('Диски Р17 Mitsubishi l200 05-15', holes(6, 17)).doubts).toEqual([
      { key: 'pcd', text: 'PCD: немає в назві' },
    ])
  })

  it('tire size on the disk name does not confuse the diameter', () => {
    expect(
      deriveDisk('Диски R15 з гумою 235/75r15 для Mitsubishi l200', holes(6, 15)).values.diameter,
    ).toBe('R15')
    expect(diameterFromSpec('16"')).toBe('R16')
    expect(diameterFromSpec('abc')).toBeNull()
  })
})

describe('tire: size + diameter', () => {
  it('size from the name, checked against width / profile', () => {
    const specs = [
      { label: 'Ширина шини', value: '245 мм' },
      { label: 'Висота профілю шини', value: '75' },
    ]
    expect(deriveTire('Комплект резини Terra Xplorer C2 A/T 245/75/R16, шини', specs)).toEqual({
      values: { tireSize: '245/75 R16', diameter: 'R16' },
      doubts: [],
    })
    expect(deriveTire('Резина  LT235/75R17  для Nissan Navara', []).values).toEqual({
      tireSize: 'LT235/75 R17',
      diameter: 'R17',
    })
  })

  it('width in «Додатково» differs → doubt', () => {
    const d = deriveTire('Шини 245/75/R16', [{ label: 'Ширина шини', value: '265 мм' }])
    expect(d.values).toEqual({})
    expect(d.doubts).toHaveLength(1)
  })
})

describe('engine code', () => {
  it.each([
    ['Двигун у зборі Nissan NAVARA d40 2.5 dCi YD25DDTi', 'YD25DDTi'],
    ['Двигун на Ford RANGER-ET MAZDA BT-50 06-12 2.5 DiTC WLAA', 'WLAA'],
    ['Двигун у зборі Mitsubishi l200/Pajero Sport 1 2.5 dCi 4D56', '4D56'],
    ['Двигун Toyota HILUX 3.0 D 1KD-FTV (підходить Prado 120/150) 1900030550', '1KD-FTV'],
    ['Двигун Toyota Land Cruiser Prado 90 3.0D 1KZTE', '1KZTE'],
    ['Двигун у зборі Kia Sorento 2.5 2002 - 2006 dCi D4CB', 'D4CB'],
    ['Двигун Mercedes-Benz ML W163 2.7 OM612', 'OM612'],
    ['Двигун Volvo XC90 (2002-2015) 2.4d Volvo S60 V70 XC70 S80 XC90 V50 2.4 D D5244T', 'D5244T'],
  ])('%s → %s', (name, code) => {
    expect(deriveEngine(name)).toEqual({ values: { engineCode: code }, doubts: [] })
  })

  it.each([
    'Двигун у зборі Ford Ranger Mazda B2500 2.5 DTi 1998-2006 5131153',
    'Двигун у зборі Nissan X-TRAIL T30 2000-2014 101028H8A0',
    'Двигун у зборі  на Mitsubishi Pajero III 1999-2006 4M410T6060',
    'Мотор  Mazda bt 25-50 ford ranger',
  ])('no code (part number / glued / none) → manual: %s', (name) => {
    const d = deriveEngine(name)
    expect(d.values).toEqual({})
    expect(d.doubts).toHaveLength(1)
  })
})

describe('plan: only empty keys, hand values kept, repeat changes nothing', () => {
  const tpl = [
    { key: 'diameter', name: 'Діаметр' },
    { key: 'pcd', name: 'PCD (розсвердловка)' },
  ]
  const derived = { values: { diameter: 'R16', pcd: '6x139.7' }, doubts: [] }

  it('empty product → both rows added with template labels', () => {
    const p = planSpecValues([], derived, tpl)
    expect(p.next).toEqual([
      { key: 'diameter', label: 'Діаметр', value: 'R16' },
      { key: 'pcd', label: 'PCD (розсвердловка)', value: '6x139.7' },
    ])
  })

  it('a hand value is kept (other value reported), rows keep their ids', () => {
    const p = planSpecValues(
      [{ id: 'a1', key: 'pcd', label: 'PCD (розсвердловка)', value: '6x139' }],
      derived,
      tpl,
    )
    expect(p.kept).toEqual([{ key: 'pcd', current: '6x139', derived: '6x139.7' }])
    expect(p.next).toEqual([
      { id: 'a1', key: 'pcd', label: 'PCD (розсвердловка)', value: '6x139' },
      { key: 'diameter', label: 'Діаметр', value: 'R16' },
    ])
  })

  it('second run on the written rows → nothing to write', () => {
    const first = planSpecValues([], derived, tpl)
    const again = planSpecValues(first.next ?? [], derived, tpl)
    expect(again.next).toBeNull()
    expect(again.same).toEqual(['diameter', 'pcd'])
  })
})

describe('«Альтернативи» of disks and tires with the filled values (Р49)', () => {
  const prod = (id: number, partType: number, sv: Record<string, string>, model = id) =>
    toReco({
      id,
      partType,
      model,
      price: 1000 + id,
      conditionLabel: 'used',
      specValues: Object.entries(sv).map(([key, value]) => ({ key, label: key, value })),
    } as unknown as Product)

  const DISK = 100
  const TIRE = 101
  const pool = [
    prod(1, DISK, { diameter: 'R16', pcd: '6x139.7' }),
    prod(2, DISK, { diameter: 'R16', pcd: '6x139.7' }), // other model — same size
    prod(3, DISK, { diameter: 'R16', pcd: '5x139.7' }),
    prod(4, DISK, { diameter: 'R15', pcd: '6x139.7' }),
    prod(5, DISK, { diameter: 'R16' }), // PCD not filled
    prod(6, TIRE, { tireSize: '245/75 R16', diameter: 'R16' }),
    prod(7, TIRE, { tireSize: '245/75 R16', diameter: 'R16' }),
    prod(8, TIRE, { tireSize: '265/70 R16', diameter: 'R16' }),
  ]

  it('disk: same diameter + PCD across models, not the other PCD / diameter', () => {
    expect(alternatives(pool[0], pool).map((p) => p.id)).toEqual([2])
  })

  it('tire: same size only (not the same diameter of another size, not disks)', () => {
    expect(alternatives(pool[5], pool).map((p) => p.id)).toEqual([7])
  })

  it('disk without PCD: no size match (another bolt pattern does not fit)', () => {
    expect(alternatives(pool[4], pool)).toEqual([])
    expect(alternatives(pool[0], pool).map((p) => p.id)).not.toContain(5)
  })
})
