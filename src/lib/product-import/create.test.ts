import { existsSync, readFileSync } from 'node:fs'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { buildWorkbook } from '@/lib/xlsx/workbook'

import { escapeCellText, RESULT_HEADER, unescapeCellText } from './columns'
import { KEYCRM_PRICE_NOTE, keepsKeycrmPrice, newProductData } from './create'
import type { NewProductData } from './parse'
import { reencodeImportPhoto } from './photos'
import { fillResultTable, resultText, type ResultRow } from './result'
import { readImportTable } from './table'

/**
 * Session 26.2b (ARCH §4.2, §4.3, §9): the draft a row makes, the result table
 * (articles + result column, read back without the result column, rows kept as
 * they were), escaping of exported texts, photos without metadata.
 */

const DATA: NewProductData = {
  name: 'Фара ліва',
  modelId: 7,
  modelLabel: 'Ford Ranger (2006–2012)',
  price: 4200,
  conditionLabel: 'Б/в, з дефектами',
  conditionText: 'Подряпина на склі.',
  warrantyDays: 0,
  oem: ['UR56-51-040'],
  cross: ['A1', 'B2'],
  alsoFits: [{ id: 8, label: 'Mazda BT-50' }],
  quantity: 2,
  pickupPointId: 1,
  pickupPointName: 'Запоріжжя',
  isOriginal: 'аналог',
  donor: null,
  partTypeId: 3,
  partTypeName: 'Фара',
  categoryId: 2,
  position: 'left',
  specValues: [{ key: 'lamp', label: 'Лампа', value: 'H4' }],
  specs: [{ label: 'Колір', value: 'чорний' }],
  reviewReasons: [],
}

describe('the draft of a new row', () => {
  it('is a draft of this batch with its key; the article is left to the hook (Р65)', () => {
    const d = newProductData(DATA, 5, '5:abc#1', null)
    expect(d).toMatchObject({
      sku: '',
      lifecycle: 'draft',
      importBatch: 5,
      importKey: '5:abc#1',
      status: 'in_stock',
      needsReview: false,
      conditionLabel: 'used_defects',
      isOriginal: 'analog',
      warrantyDays: 0,
      quantity: 2,
      inReserve: 0,
      oem: [{ number: 'UR56-51-040' }],
      crossNumbers: [{ number: 'A1' }, { number: 'B2' }],
      alsoFits: [8],
      partType: 3,
      position: 'left',
    })
  })

  it('a row on review is created hidden with its reasons', () => {
    const d = newProductData({ ...DATA, reviewReasons: ['markup'] }, 5, '5:abc#1', 9)
    expect(d).toMatchObject({
      status: 'hidden',
      needsReview: true,
      reviewReasons: ['markup'],
      donor: 9,
    })
  })
})

describe('texts in exported tables (ARCH §9)', () => {
  it('a leading = + - @ is escaped and read back', () => {
    for (const v of ['=SUM(A1)', '+380', '-5', '@x']) {
      expect(escapeCellText(v)).toBe(`'${v}`)
      expect(unescapeCellText(escapeCellText(v))).toBe(v)
    }
    expect(escapeCellText('Фара')).toBe('Фара')
    expect(unescapeCellText("'Фара")).toBe("'Фара")
  })
})

const row = (over: Partial<ResultRow>): ResultRow => ({
  sheet: 'Кузов',
  row_number: '2',
  raw: {},
  kind: 'new',
  errors: [],
  outcome: null,
  outcome_text: null,
  sku: null,
  part_type: '3',
  similar: false,
  photo_errors: null,
  ...over,
})

describe('result text', () => {
  it('says what happened to each row', () => {
    expect(resultText(row({ outcome: 'created', sku: 'FR06-0012' }))).toBe(
      'Створено чернетку FR06-0012.',
    )
    expect(
      resultText(row({ outcome: 'created', sku: 'FR06-0012', photo_errors: ['3.jpg — HEIC'] })),
    ).toContain('Фото з помилкою: 3.jpg — HEIC')
    expect(resultText(row({ errors: [{ code: 'x', text: 'Не заповнено «Ціна».' }] }))).toBe(
      'Помилка: Не заповнено «Ціна».',
    )
    expect(resultText(row({ kind: 'update', outcome: 'changed' }))).toMatch(/Картку змінено/)
    expect(resultText(row({ kind: 'update', outcome: 'unchanged' }))).toBe('Без змін.')
    expect(resultText(row({ part_type: null }))).toMatch(/не вибрано тип/)
    expect(resultText(row({ similar: true }))).toMatch(/не підтверджено/)
    expect(resultText(row({ kind: 'skip' }))).toMatch(/Порожній рядок/)
    expect(resultText(row({ outcome: 'created', outcome_text: 'Чернетку видалено.' }))).toBe(
      'Чернетку видалено.',
    )
  })
})

describe('prices from KeyCRM (Р92)', () => {
  const on = { PRICE_FROM_KEYCRM: 'true' } as unknown as NodeJS.ProcessEnv
  it('a linked product keeps its price only while prices come from KeyCRM', () => {
    expect(keepsKeycrmPrice({ keycrmOfferId: 795 }, on)).toBe(true)
    expect(keepsKeycrmPrice({ keycrmOfferId: null }, on)).toBe(false)
    expect(keepsKeycrmPrice({ keycrmOfferId: 795 }, {} as unknown as NodeJS.ProcessEnv)).toBe(false)
  })
  it('the result table says the price was left to KeyCRM', () => {
    expect(
      resultText(row({ kind: 'update', outcome: 'updated', outcome_text: KEYCRM_PRICE_NOTE })),
    ).toBe(`Оновлено. ${KEYCRM_PRICE_NOTE}`)
    expect(
      resultText(row({ kind: 'update', outcome: 'unchanged', outcome_text: KEYCRM_PRICE_NOTE })),
    ).toBe(`Без змін. ${KEYCRM_PRICE_NOTE}`)
  })
})

describe('result table (ARCH §4.3)', () => {
  const HEAD = ['Артикул', 'Папка з фото', 'Назва *', 'Авто *', 'Ціна, грн *']
  const client = buildWorkbook([
    {
      name: 'Кузов',
      header: true,
      rows: [
        HEAD,
        ['DLS-10001', '1', 'Фара ліва', 'Ford Ranger (2006–2012)', '4200'],
        ['DLS-10002', '2', 'Фара права', 'Ford Ranger (2006–2012)', ''],
        ['', '3', 'Капот', 'Ford Ranger (2006–2012)', '9000'],
      ],
    },
  ])

  it('fills the articles of created rows and adds the result column', () => {
    const out = fillResultTable(client, [
      { sheet: 'Кузов', rowNumber: 2, sku: 'FR06-0012', text: 'Створено чернетку FR06-0012.' },
      { sheet: 'Кузов', rowNumber: 3, sku: null, text: 'Помилка: Не заповнено «Ціна».' },
      { sheet: 'Кузов', rowNumber: 4, sku: 'FR06-0013', text: 'Створено чернетку FR06-0013.' },
    ])
    const read = readImportTable(out)
    if (!read.ok) throw new Error(read.reason)
    // The result column is not data: headers and rows as the client's, articles filled.
    expect(read.sheets[0].headers).toEqual(HEAD)
    expect(read.rows.map((r) => r.raw['Артикул'])).toEqual(['FR06-0012', 'DLS-10002', 'FR06-0013'])
    expect(read.rows[1].raw['Назва *']).toBe('Фара права')
    expect(out.toString('latin1')).not.toContain('<f>')
    // Downloaded again from a re-uploaded result: still one result column.
    const again = fillResultTable(out, [
      { sheet: 'Кузов', rowNumber: 2, sku: null, text: 'Без змін.' },
    ])
    const xml = again.toString('utf8')
    expect(xml.split(RESULT_HEADER).length).toBeLessThanOrEqual(2)
  })
})

describe('photo re-encode (ARCH §9)', () => {
  it('JPEG without EXIF / GPS, rotated, at most 2560 px', async () => {
    const src = await sharp({
      create: { width: 3000, height: 1000, channels: 3, background: '#808080' },
    })
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: { IFD0: { Make: 'iPhone' }, IFD3: { GPSLatitudeRef: 'N' } },
      })
      .toBuffer()
    expect((await sharp(src).metadata()).exif).toBeDefined()
    const out = await reencodeImportPhoto(src)
    const meta = await sharp(out).metadata()
    expect(meta.format).toBe('jpeg')
    expect(meta.exif).toBeUndefined()
    expect(meta.orientation).toBeUndefined()
    // Orientation 6 = rotated 90°: portrait after rotation, long side 2560.
    expect(meta.width).toBeLessThan(meta.height ?? 0)
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(2560)
  })

  it('a broken file is refused', async () => {
    await expect(reencodeImportPhoto(Buffer.from('not an image'))).rejects.toThrow()
  })
})

// The client's real v4 (git-ignored): the result table keeps every row readable.
const CLIENT_V4 = 'docs/products/private/DLSAuto_tovary_shablon_v4.xlsx'
describe.skipIf(!existsSync(CLIENT_V4))("client's v4 table", () => {
  it('result table: rows read back the same, articles where created', () => {
    const buf = readFileSync(CLIENT_V4)
    const before = readImportTable(buf)
    if (!before.ok) throw new Error(before.reason)
    const first = before.rows[0]
    const out = fillResultTable(
      buf,
      before.rows.map((r, i) => ({
        sheet: r.sheet,
        rowNumber: r.rowNumber,
        sku: i === 0 ? 'NV05-0001' : null,
        text: 'x',
      })),
    )
    const after = readImportTable(out)
    if (!after.ok) throw new Error(after.reason)
    expect(after.rows.length).toBe(before.rows.length)
    expect(after.rows[0].raw).toEqual({
      ...first.raw,
      [Object.keys(first.raw).find((h) => /^артикул/i.test(h)) ?? 'Артикул']: 'NV05-0001',
    })
    for (let i = 1; i < before.rows.length; i++)
      expect(after.rows[i].raw).toEqual(before.rows[i].raw)
  })
})
