import { existsSync, readFileSync } from 'fs'

import { describe, expect, it } from 'vitest'

import { cellValue, listRows, readSharedStrings, rowCells, sheetPartByName } from '@/lib/xlsx/sheet'
import { entryContent, newEntry, readZip, writeZip, type ZipEntry } from '@/lib/xlsx/zip'

import { replacePromCodes } from './code-replace'
import { PromExportError, type SiteProductRef } from './export-match'
import { promGroupIdsFile } from './group-ids'
import { readWorkbook } from './xlsx'

// ── a small file shaped like a Prom export (openpyxl inline strings, numeric
// ids, absent cells for empty values, two tabs) ────────────────────────────────
const SHEET1 = `<?xml version='1.0' encoding='utf-8'?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><outlinePr summaryBelow="1" summaryRight="1"/></sheetPr><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Код_товару</t></is></c><c r="B1" t="inlineStr"><is><t>Назва_позиції</t></is></c><c r="C1" t="inlineStr"><is><t>Наявність</t></is></c><c r="D1" t="inlineStr"><is><t>Унікальний_ідентифікатор</t></is></c><c r="E1" t="inlineStr"><is><t>Ідентифікатор_товару</t></is></c><c r="F1" t="inlineStr"><is><t>Номер_групи</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>4943873</t></is></c><c r="B2" t="inlineStr"><is><t>Турбина &amp; «Ford»</t></is></c><c r="C2" t="inlineStr"><is><t>+</t></is></c><c r="D2" t="n"><v>2709167861</v></c><c r="F2" t="n"><v>145787767</v></c></row><row r="3"><c r="B3" t="inlineStr"><is><t>Без коду</t></is></c><c r="C3" t="inlineStr"><is><t>-</t></is></c><c r="D3" t="n"><v>2710386073</v></c><c r="E3" t="inlineStr"></c></row><row r="4"><c r="A4" t="inlineStr"><is><t>r16</t></is></c><c r="B4" t="inlineStr"><is><t>Немає на сайті</t></is></c><c r="C4" t="inlineStr"><is><t>+</t></is></c><c r="D4" t="n"><v>3038399837</v></c></row><row r="5"><c r="A5" t="inlineStr"><is><t>TD-0006</t></is></c><c r="B5" t="inlineStr"><is><t>Диски</t></is></c><c r="D5" t="n"><v>2822272205</v></c><c r="E5" t="inlineStr"><is><t>TD-0006</t></is></c></row></sheetData><pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.5" footer="0.5"/></worksheet>`

const SHEET2 = `<?xml version='1.0' encoding='utf-8'?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Номер_групи</t></is></c><c r="B1" t="inlineStr"><is><t>Назва_групи</t></is></c><c r="C1" t="inlineStr"><is><t>Назва_групи_укр</t></is></c><c r="D1" t="inlineStr"><is><t>Ідентифікатор_групи</t></is></c><c r="E1" t="inlineStr"><is><t>Номер_батьківської_групи</t></is></c></row><row r="2"><c r="A2" t="n"><v>145787767</v></c><c r="B2" t="inlineStr"><is><t>Ford ranger</t></is></c><c r="C2" t="inlineStr"><is><t>Ford ranger</t></is></c><c r="E2" t="inlineStr"></c></row><row r="3"><c r="A3" t="n"><v>145801395</v></c><c r="B3" t="inlineStr"><is><t>Nissan</t></is></c><c r="D3" t="n"><v>777</v></c></row></sheetData></worksheet>`

const WORKBOOK = `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="Export Products Sheet" sheetId="1" state="visible" r:id="rId1"/><sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="Export Groups Sheet" sheetId="2" state="visible" r:id="rId2"/></sheets></workbook>`
const RELS = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet1.xml" Id="rId1"/><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>`

function fixture(): Buffer {
  const when = new Date(2026, 10, 20, 15, 30, 54)
  const e = (n: string, s: string) => newEntry(n, Buffer.from(s, 'utf8'), when)
  return writeZip([
    e('docProps/app.xml', '<Properties/>'),
    e('xl/worksheets/sheet1.xml', SHEET1),
    e('xl/worksheets/sheet2.xml', SHEET2),
    e('xl/workbook.xml', WORKBOOK),
    e('xl/_rels/workbook.xml.rels', RELS),
    e('[Content_Types].xml', '<Types/>'),
  ])
}

const PRODUCTS: SiteProductRef[] = [
  { sku: 'FR06-0002', promId: '2709167861' },
  { sku: 'ND40-0003', promId: '2710386073' },
  { sku: 'TD-0006', promId: '2822272205' },
  { sku: 'NEW-0001', promId: null },
]

const PRODUCTS_PART = 'xl/worksheets/sheet1.xml'
const GROUPS_PART = 'xl/worksheets/sheet2.xml'

/** Cells of every row as { col: raw xml }, keyed by row number. */
function cellsByRow(xml: string): Map<number, Map<string, string>> {
  return new Map(
    listRows(xml).map((row) => [row.r, new Map(rowCells(row.xml).map((c) => [c.col, c.xml]))]),
  )
}

/** Text of a worksheet outside <sheetData>…</sheetData>. */
function outside(xml: string): string {
  return xml.replace(/<sheetData\b[\s\S]*<\/sheetData>/, '')
}

/**
 * Assert that `after` differs from `before` only in the given columns of the
 * given rows: every other zip part keeps its exact compressed bytes, the
 * products sheet keeps everything outside sheetData, every other cell's XML.
 */
function assertOnlyColumnsChanged(
  before: Buffer,
  after: Buffer,
  cols: string[],
  changedParts: string[] = [PRODUCTS_PART],
) {
  const a = readZip(before)
  const b = readZip(after)
  expect(b.map((e) => e.name)).toEqual(a.map((e) => e.name))
  for (const ea of a) {
    const eb = b.find((e) => e.name === ea.name) as ZipEntry
    if (changedParts.includes(ea.name)) continue
    expect(Buffer.compare(eb.data, ea.data), ea.name).toBe(0)
    expect([eb.crc, eb.size, eb.time, eb.date, eb.method]).toEqual([
      ea.crc,
      ea.size,
      ea.time,
      ea.date,
      ea.method,
    ])
  }
  const xa = entryContent(a.find((e) => e.name === PRODUCTS_PART) as ZipEntry).toString('utf8')
  const xb = entryContent(b.find((e) => e.name === PRODUCTS_PART) as ZipEntry).toString('utf8')
  expect(outside(xb)).toBe(outside(xa))
  const ra = cellsByRow(xa)
  const rb = cellsByRow(xb)
  for (const [r, cellsB] of rb) {
    const cellsA = ra.get(r) as Map<string, string>
    expect(cellsA, `row ${r}`).toBeDefined()
    for (const [col, x] of cellsA) if (!cols.includes(col)) expect(cellsB.get(col)).toBe(x)
    for (const [col, x] of cellsB) if (!cols.includes(col)) expect(cellsA.get(col)).toBe(x)
  }
}

describe('Prom code replacement (STAGE_FEEDS_1 §4)', () => {
  it('sets «Код_товару» and «Ідентифікатор_товару» = sku on matched rows only', () => {
    const src = fixture()
    const { file, summary } = replacePromCodes(src, PRODUCTS)
    const rows = readWorkbook(file)[0].rows
    expect(rows[1].slice(0, 5)).toEqual([
      'FR06-0002',
      'Турбина & «Ford»',
      '+',
      '2709167861',
      'FR06-0002',
    ])
    // Row without a code cell: both cells are inserted in column order.
    expect(rows[2][0]).toBe('ND40-0003')
    expect(rows[2][4]).toBe('ND40-0003')
    // Row without a site product: untouched.
    expect(rows[3].slice(0, 4)).toEqual(['r16', 'Немає на сайті', '+', '3038399837'])
    expect(rows[3][4] ?? '').toBe('')
    expect(summary).toMatchObject({
      rowsTotal: 4,
      matched: 3,
      rowsChanged: 3,
      rowsInFile: 4,
      // FR06: 2, ND40: 2, TD-0006 already had both → 0.
      changedCells: 4,
      unmatchedPromIds: ['3038399837'],
      siteNotInFile: ['NEW-0001'],
      groupsFilled: 0,
    })
    assertOnlyColumnsChanged(src, file, ['A', 'E'])
    // Row 4 (no site product) is byte-identical.
    const after = entryContent(readZip(file).find((e) => e.name === PRODUCTS_PART) as ZipEntry)
    const row4 = (x: string) => listRows(x).find((r) => r.r === 4)?.xml
    expect(row4(after.toString('utf8'))).toBe(row4(SHEET1))
  })

  it('keeps the groups tab untouched unless asked, then fills only empty ids', () => {
    const src = fixture()
    const plain = replacePromCodes(src, PRODUCTS).file
    const g = (f: Buffer) => readZip(f).find((e) => e.name === GROUPS_PART) as ZipEntry
    expect(Buffer.compare(g(plain).data, g(src).data)).toBe(0)

    const { file, summary } = replacePromCodes(src, PRODUCTS, { fillGroupIds: true })
    expect(summary.groupsFilled).toBe(1)
    const groups = readWorkbook(file)[1].rows
    expect(groups[1][3]).toBe('145787767') // filled from «Номер_групи»
    expect(groups[2][3]).toBe('777') // already set — kept
    const gx = entryContent(g(file)).toString('utf8')
    expect(gx).toContain('<c r="D2" t="n"><v>145787767</v></c><c r="E2" t="inlineStr"></c>')
    assertOnlyColumnsChanged(src, file, ['A', 'E'], [PRODUCTS_PART, GROUPS_PART])
  })

  it('trial: first N matched rows, header kept, other rows dropped', () => {
    const { file, summary } = replacePromCodes(fixture(), PRODUCTS, { trial: { first: 1 } })
    const rows = readWorkbook(file)[0].rows
    expect(rows).toHaveLength(2)
    expect(rows[0][0]).toBe('Код_товару')
    expect(rows[1][0]).toBe('FR06-0002')
    expect(summary.rowsInFile).toBe(1)
    expect(summary.rowsTotal).toBe(4) // the summary still covers the whole file
  })

  it('trial: by promId list, reporting ids that are not in the file', () => {
    const { file, summary } = replacePromCodes(fixture(), PRODUCTS, {
      trial: { promIds: ['2822272205', '3038399837', '1'] },
    })
    const rows = readWorkbook(file)[0].rows
    expect(rows.map((r) => r[3])).toEqual(['Унікальний_ідентифікатор', '3038399837', '2822272205'])
    expect(summary.rowsInFile).toBe(2)
    expect(summary.trialNotFound).toEqual(['1'])
  })

  it('rejects files that are not a Prom export', () => {
    expect(() => replacePromCodes(Buffer.from('nope'), PRODUCTS)).toThrow(PromExportError)
  })

  // ── on the client's real export (git-ignored docs/products/private) — runs
  // locally where the file is, not in CI ─────────────────────────────────────
  const EXPORT = 'docs/products/private/export-products-20-11-26_15-30-47.xlsx'
  const MAP = 'docs/products/private/prom-sku-map.csv'
  const real = existsSync(EXPORT) && existsSync(MAP)
  const realProducts = (): SiteProductRef[] =>
    readFileSync(MAP, 'utf8')
      .trim()
      .split('\n')
      .slice(1)
      .map((l) => l.split(','))
      .map(([promId, , , sku]) => ({ promId, sku }))

  it.skipIf(!real)(
    '20.11 export: only the two columns change, 2 rows untouched',
    () => {
      const src = readFileSync(EXPORT)
      const { file, summary } = replacePromCodes(src, realProducts())
      expect(summary.rowsTotal).toBe(1407)
      expect(summary.matched).toBe(1405)
      expect(summary.rowsChanged).toBe(1405)
      expect(summary.unmatchedPromIds).toEqual(['3038399837', '3228188941'])
      // Code column A, «Ідентифікатор_товару» column Z (this export's layout).
      assertOnlyColumnsChanged(src, file, ['A', 'Z'])
      const entries = readZip(src)
      const shared = readSharedStrings(entries)
      const part = sheetPartByName(entries, 'Export Products Sheet') as string
      const before = cellsByRow(
        entryContent(entries.find((e) => e.name === part) as ZipEntry).toString('utf8'),
      )
      const afterEntries = readZip(file)
      const after = cellsByRow(
        entryContent(afterEntries.find((e) => e.name === part) as ZipEntry).toString('utf8'),
      )
      // Unmatched rows are byte-identical; matched rows carry the sku in A and Z.
      let changed = 0
      for (const [r, cells] of after) {
        if (r === 1) continue
        const id = cellValue(rowCells(`<row>${cells.get('Y')}</row>`)[0], shared)
        const sku = realProducts().find((p) => p.promId === id)?.sku
        if (!sku) {
          expect([...cells.entries()]).toEqual([
            ...(before.get(r) as Map<string, string>).entries(),
          ])
          continue
        }
        for (const col of ['A', 'Z']) {
          expect(cellValue(rowCells(`<row>${cells.get(col)}</row>`)[0], shared)).toBe(sku)
          const old = before.get(r)?.get(col)
          if ((old ? cellValue(rowCells(`<row>${old}</row>`)[0], shared) : '') !== sku) changed++
        }
      }
      expect(summary.changedCells).toBe(changed)
      console.info(`[code-replace] 20.11 export: ${summary.changedCells} cells changed`)

      const trial = replacePromCodes(src, realProducts(), { trial: { first: 5 } })
      expect(readWorkbook(trial.file)[0].rows).toHaveLength(6)
      // Own limit: the full 1407-row file takes ~3 s alone and ~14 s with the
      // whole suite running in parallel (default 5 s is not enough).
    },
    60_000,
  )
})

describe('Prom group ids file (STAGE_PROM_FEED_GROUPS)', () => {
  const g = (f: Buffer) => readZip(f).find((e) => e.name === GROUPS_PART) as ZipEntry

  it('all groups: empty ids = «Номер_групи», set ids kept, product sheet byte-identical', () => {
    const src = fixture()
    const { file, summary } = promGroupIdsFile(src)
    expect(summary).toEqual({ groupsTotal: 2, groupsFilled: 1, rowsInFile: 4, rowsTotal: 4 })
    const groups = readWorkbook(file)[1].rows
    expect(groups[1][3]).toBe('145787767')
    expect(groups[2][3]).toBe('777')
    expect(entryContent(g(file)).toString('utf8')).toContain(
      '<c r="D2" t="n"><v>145787767</v></c><c r="E2" t="inlineStr"></c>',
    )
    // Codes are not replaced: only the groups part differs from the export.
    assertOnlyColumnsChanged(src, file, [], [GROUPS_PART])
    const p = (f: Buffer) => readZip(f).find((e) => e.name === PRODUCTS_PART) as ZipEntry
    expect(Buffer.compare(p(file).data, p(src).data)).toBe(0)
  })

  it('trial: one group filled, only its product rows, every group row kept', () => {
    const src = fixture()
    const { file, summary } = promGroupIdsFile(src, { group: '145787767' })
    expect(summary).toMatchObject({ groupsFilled: 1, rowsInFile: 1, rowsTotal: 4 })
    const [products, groups] = readWorkbook(file)
    expect(products.rows).toHaveLength(2)
    expect(products.rows[1][0]).toBe('4943873') // unchanged code
    expect(groups.rows).toHaveLength(3)
    expect(groups.rows[1][3]).toBe('145787767')

    const other = promGroupIdsFile(src, { group: '145801395' }) // id already set
    expect(other.summary.groupsFilled).toBe(0)
    expect(readWorkbook(other.file)[1].rows[1][3] ?? '').toBe('')
  })

  it('rejects a group that is not on the groups tab, and non-Prom files', () => {
    expect(() => promGroupIdsFile(fixture(), { group: '145678649' })).toThrow(PromExportError)
    expect(() => promGroupIdsFile(Buffer.from('nope'))).toThrow(PromExportError)
  })

  // The client's 18.12 export (git-ignored) — runs locally where the file is.
  const EXPORT_1812 = 'docs/products/private/export-products-18-12-26_22-55-05.xlsx'
  it.skipIf(!existsSync(EXPORT_1812))(
    '18.12 export: 32 groups filled, products untouched; trial group keeps its rows',
    () => {
      const src = readFileSync(EXPORT_1812)
      const { file, summary } = promGroupIdsFile(src)
      expect(summary).toEqual({
        groupsTotal: 32,
        groupsFilled: 32,
        rowsInFile: 1422,
        rowsTotal: 1422,
      })
      const groups = readWorkbook(file)[1].rows
      const h = groups[0]
      for (const r of groups.slice(1)) {
        expect(r[h.indexOf('Ідентифікатор_групи')]).toBe(r[h.indexOf('Номер_групи')])
      }
      const before = readZip(src)
      const after = readZip(file)
      const part = sheetPartByName(before, 'Export Groups Sheet') as string
      for (const e of before) {
        if (e.name === part) continue
        const b = after.find((x) => x.name === e.name) as ZipEntry
        expect(Buffer.compare(b.data, e.data), e.name).toBe(0)
      }
      const trial = promGroupIdsFile(src, { group: '153452127' }) // Isuzu D-MAX
      expect(trial.summary).toMatchObject({ groupsFilled: 1, rowsInFile: 1 })
    },
    60_000,
  )
})
