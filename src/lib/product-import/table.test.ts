import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { buildWorkbook } from '@/lib/xlsx/workbook'
import { readZip, entryContent } from '@/lib/xlsx/zip'

import { headerKey } from './columns'
import { readImportTable } from './table'
import { buildImportTemplate, specHeader, templateModelLabel, type TemplateData } from './template'

const V4 = 'docs/products/DLSAuto_tovary_shablon_v4.xlsx'
const V5 = 'docs/products/DLSAuto_tovary_shablon_v5.xlsx'
// The client's filled v4 (git-ignored): runs only where the file is present.
const CLIENT_V4 = 'docs/products/private/DLSAuto_tovary_shablon_v4.xlsx'

const DATA: TemplateData = {
  categories: [
    {
      name: 'Двигуни',
      specs: [
        { name: "Об'єм", unit: 'л', type: 'number', required: true, forTypes: [], options: [] },
        {
          name: 'Паливо',
          unit: null,
          type: 'select',
          required: true,
          forTypes: [],
          options: ['дизель', 'бензин'],
        },
        {
          name: 'Код двигуна',
          unit: null,
          type: 'text',
          required: true,
          forTypes: ['Двигун у зборі'],
          options: [],
        },
      ],
    },
    { name: 'Підвіска та ходова', specs: [] },
  ],
  models: ['Ford Ranger (2006–2012)', 'Isuzu D-Max'],
  conditions: ['Б/в, перевірений', 'Б/в'],
  pickupPoints: ['Запоріжжя', 'Дніпро'],
  originals: ['оригінал', 'аналог'],
}

describe('readImportTable', () => {
  it('reads the v4 and v5 templates by headers (no data rows — only article codes)', () => {
    const v4 = readImportTable(readFileSync(V4))
    const v5 = readImportTable(readFileSync(V5))
    expect(v4.ok && v4.template).toBe('v4')
    expect(v5.ok && v5.template).toBe('v5')
    if (!v4.ok || !v5.ok) return
    expect(v4.rows).toHaveLength(0)
    expect(v5.rows).toHaveLength(0)
    expect(v4.sheets.map((s) => s.name)).not.toContain('Приклад')
    expect(v5.sheets).toHaveLength(9)
    expect(v5.sheets[0].columns.cross).toBe('Крос-номери / замінники')
  })

  it.skipIf(!existsSync(CLIENT_V4))("reads the client's v4: 61 data rows with row numbers", () => {
    const r = readImportTable(readFileSync(CLIENT_V4))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.template).toBe('v4')
    expect(r.rows).toHaveLength(61)
    expect(r.rows[0]).toMatchObject({ sheet: 'Кузовні деталі', rowNumber: 2 })
    expect(r.rows[0].raw['Назва *']).toBeTruthy()
  })

  it('reads the site template and its rows; formulas are not computed', () => {
    const empty = readImportTable(buildImportTemplate(DATA))
    expect(empty.ok && empty.template).toBe('site')
    // A filled sheet: a row with only an article is not data; a formula cell
    // (saved value) is read as text.
    const wb = buildWorkbook([
      {
        name: 'Двигуни',
        rows: [
          ['Артикул', 'Папка з фото', 'Назва *', 'Авто *', 'Ціна, грн *'],
          ['FR06-0001', '', '', '', ''],
          ['', '1', 'Двигун', 'Ford Ranger (2006–2012)', 85000],
          ['', 'й-папка', '=HYPERLINK("http://x")', 'Isuzu D-Max', '1'],
        ],
      },
    ])
    const r = readImportTable(wb)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.template).toBe('v4')
    expect(r.rows.map((x) => x.rowNumber)).toEqual([3, 4])
    expect(r.rows[0].raw).toEqual({
      'Папка з фото': '1',
      'Назва *': 'Двигун',
      'Авто *': 'Ford Ranger (2006–2012)',
      'Ціна, грн *': '85000',
    })
    expect(r.rows[1].raw['Назва *']).toBe('=HYPERLINK("http://x")')
  })

  it('refuses .xls, non-tables, macro workbooks and tables without «Назва»/«Авто»', () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])
    expect(readImportTable(ole)).toMatchObject({ ok: false, reason: expect.stringMatching(/xls/) })
    expect(readImportTable(Buffer.from('a,b,c'))).toMatchObject({ ok: false })
    const noHeaders = buildWorkbook([{ name: 'Аркуш', rows: [['Колонка'], ['x']] }])
    expect(readImportTable(noHeaders)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/Назва/),
    })
  })
})

describe('import template', () => {
  const file = buildImportTemplate(DATA, new Date('2026-12-13T10:00:00Z'))
  const parts = new Map(readZip(file).map((e) => [e.name, entryContent(e).toString('utf8')]))

  it('has the instruction, models, example, hidden lists/meta and one sheet per category', () => {
    const wb = parts.get('xl/workbook.xml')!
    const names = [...wb.matchAll(/<sheet name="([^"]*)"([^>]*)>/g)].map(
      (m) => `${m[1]}${m[2].includes('state="hidden"') ? ' (hidden)' : ''}`,
    )
    expect(names).toEqual([
      'Як заповнювати',
      'Моделі',
      'Приклад',
      'lists (hidden)',
      'meta (hidden)',
      'Двигуни',
      'Підвіска та ходова',
    ])
  })

  it('category sheet: v5 columns + «Папка з фото», text columns, drop-downs', () => {
    const sheet = parts.get('xl/worksheets/sheet6.xml')!
    expect(sheet).toContain('>Артикул<')
    expect(sheet).toContain('>Папка з фото<')
    expect(sheet).toContain('>Об&apos;єм, л *<'.replace('&apos;', "'"))
    expect(sheet).toContain('>Код двигуна * (для: Двигун у зборі)<')
    // A and B (Артикул, Папка з фото) and I, J (OEM, cross) are text (style 1).
    for (const col of [1, 2, 9, 10])
      expect(sheet).toMatch(new RegExp(`<col min="${col}" max="${col}"[^>]*style="1"`))
    expect(sheet).toContain('sqref="D2:D1001"><formula1>lists!$A$1:$A$2</formula1>')
    expect(sheet).toMatch(/errorStyle="warning"[^>]*sqref="D2:D1001"/)
    expect(sheet).toContain('sqref="F2:F1001"><formula1>lists!$B$1:$B$2</formula1>')
    expect(sheet).toContain('sqref="M2:M1001"><formula1>lists!$C$1:$C$2</formula1>')
    expect(sheet).toContain('sqref="R2:R1001"><formula1>lists!$E$1:$E$2</formula1>')
  })

  it('model labels and characteristic headers as v5', () => {
    expect(
      templateModelLabel({
        brand: 'Mitsubishi',
        name: 'L200',
        generation: 'III',
        yearFrom: 1996,
        yearTo: 2005,
      }),
    ).toBe('Mitsubishi L200 III (1996–2005)')
    expect(templateModelLabel({ brand: 'Peugeot', name: 'Landtrek', yearFrom: 2020 })).toBe(
      'Peugeot Landtrek (2020–…)',
    )
    expect(templateModelLabel({ brand: 'Isuzu', name: 'D-Max' })).toBe('Isuzu D-Max')
    expect(headerKey(specHeader(DATA.categories[0].specs[2]))).toBe('код двигуна')
  })
})
