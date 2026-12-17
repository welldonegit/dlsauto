import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { readWorkbook } from '@/integrations/prom/xlsx'
import { POSITIONS } from '@/lib/rules/position'

import { CATEGORIES, MODELS, PART_TYPES } from '../../../scripts/seed/catalog-reference'
import { PART_TYPE_ALIASES } from '../../../scripts/seed/part-aliases'
import {
  CONDITION_VALUE,
  diffOf,
  matchModel,
  ORIGINAL_VALUE,
  parseNumber,
  parseRow,
  priceText,
  rowKeys,
  similarKey,
  tableLabelOf,
  type CategoryRef,
  type CurrentProduct,
  type ImportDicts,
  type ModelRef,
  type RowContext,
} from './parse'
import { buildTypeDictionary, detectPosition, detectType } from './part-type'
import { readImportTable } from './table'
import { templateModelLabel } from './template'

/** The dictionaries of the seed (the same reference data as the live DB). */
function seedDicts(): ImportDicts {
  const categories = new Map<number, CategoryRef>()
  const catId = new Map<string, number>()
  CATEGORIES.forEach((c, i) => {
    catId.set(c.slug, i + 1)
    categories.set(i + 1, {
      id: i + 1,
      name: c.name,
      slug: c.slug,
      specs: c.specTemplate.map((s) => ({
        key: s.key,
        name: s.name,
        unit: s.unit ?? null,
        type: s.type,
        required: Boolean(s.required),
        requiredForTypes: (s.requiredForTypes ?? []).map(
          (n) => PART_TYPES.findIndex((t) => t.name === n) + 1,
        ),
        options: s.options ?? [],
      })),
    })
  })
  const typeCategory = new Map<number, number>()
  PART_TYPES.forEach((t, i) => typeCategory.set(i + 1, catId.get(t.categorySlug) ?? 0))
  const models: ModelRef[] = MODELS.map((m, i) => ({
    ...m,
    id: i + 1,
    generation: m.gen ?? null,
    label: templateModelLabel({
      brand: m.brand,
      name: m.name,
      generation: m.gen,
      yearFrom: m.from,
      yearTo: m.to,
    }),
  }))
  return {
    types: buildTypeDictionary(
      // Synonyms as `seed:part-aliases` writes them into Payload.
      PART_TYPES.map((t, i) => ({
        id: i + 1,
        name: t.name,
        positionRule: t.positionRule,
        aliases: PART_TYPE_ALIASES[t.name] ?? [],
      })),
    ),
    typeCategory,
    categories,
    models,
    pickupPoints: [
      { id: 1, name: 'Запоріжжя', isDefault: true },
      { id: 2, name: 'Дніпро', isDefault: false },
    ],
  }
}

const dicts = seedDicts()
const modelId = (label: string) => dicts.models.find((m) => m.label === label)?.id ?? -1
const ctx = (over: Partial<RowContext> = {}): RowContext => ({
  dicts,
  sheet: 'Кузовні деталі',
  hasCrossColumn: true,
  current: null,
  renamedTo: null,
  productCategoryId: null,
  ...over,
})

const ROW = {
  'Папка з фото': '1',
  'Назва *': 'Двері передні ліві',
  'Авто *': 'Nissan Navara D40 (2005–2015)',
  'Ціна, грн *': '6500',
  'Стан *': 'Б/в, перевірений',
  'Опис *': 'Без вм’ятин.',
  'Гарантія, днів *': '14',
}

describe('part type and side from the name (Р54)', () => {
  // The Prom markup (in git): name → type and side, made by hand-checked rules.
  const markup = readWorkbook(readFileSync('docs/products/DLSAuto_prom_rozmitka.xlsx'))[0]
  const head = markup.rows[0]
  const col = (h: string) => head.indexOf(h)
  const rows = markup.rows
    .slice(1)
    .map((r) => ({
      name: r[col('Назва (укр)')],
      type: r[col('Тип деталі')],
      pos: r[col('Розташування')],
    }))
    .filter((r) => r.name && r.type)

  it('recognizes the type of ≥ 97 % of the Prom names, wrong on ≤ 1 %', () => {
    let ok = 0
    let wrong = 0
    for (const r of rows) {
      const t = detectType(r.name, dicts.types)
      if (t?.name === r.type) ok++
      else if (t) wrong++
    }
    expect(ok / rows.length).toBeGreaterThan(0.97)
    expect(wrong / rows.length).toBeLessThan(0.01)
  })

  // The markup also set sides the name does not say («Піввісь передня» for an
  // lr type; «водійська» for a power-steering pump) — there the parse sends the
  // row to review (null) or keeps «—», which is the safe answer.
  it('reads the side of ≥ 93 % of the names whose markup has one, a different side ≤ 3 %', () => {
    const label = new Map<string, string>(POSITIONS.map((p) => [p.label, p.value]))
    const sided = rows.filter((r) => r.pos && r.pos !== '—' && label.has(r.pos))
    let ok = 0
    let other = 0
    for (const r of sided) {
      const t = PART_TYPES.find((x) => x.name === r.type)
      if (!t) continue
      const got = detectPosition(r.name, t.positionRule)
      if (got === label.get(r.pos)) ok++
      else if (got != null) other++
    }
    expect(sided.length).toBeGreaterThan(300)
    expect(ok / sided.length).toBeGreaterThan(0.93)
    expect(other / sided.length).toBeLessThan(0.03)
  })

  it('takes the earliest match, on a tie the longest; Latin look-alikes', () => {
    const t = (n: string) => detectType(n, dicts.types)?.name ?? null
    expect(t('Подушка двигуна Ranger')).toBe('Подушка двигуна')
    expect(t('Двигун у зборі YD25')).toBe('Двигун у зборі')
    expect(t('Важіль передньої підвіски нижній, лівий')).toBe('Важіль нижній')
    expect(t('Насос паливний високого тиску (ПНВТ)')).toBe('ПНВТ')
    expect(t('Cтартер Toyota')).toBe('Стартер')
    expect(t('Щось незрозуміле')).toBeNull()
  })

  it('composes the side by the type rule; a required side missing → null', () => {
    expect(detectPosition('Торсіон передній лівий', 'lr')).toBe('front-left')
    expect(detectPosition('Фари, пара', 'lr')).toBe('pair')
    expect(detectPosition('Торсіон', 'lr')).toBeNull()
    expect(detectPosition('Бампер передній', 'fb')).toBe('front')
    expect(detectPosition('Бампер', 'fb')).toBeNull()
    expect(detectPosition('Капот', 'none')).toBe('none')
    expect(detectPosition('Скло лобове', 'any')).toBe('front')
  })
})

describe('values', () => {
  it('numbers: spaces, comma, «.0»', () => {
    expect(parseNumber('1 000')).toBe(1000)
    expect(parseNumber('1000,5')).toBe(1000.5)
    expect(parseNumber('14.0')).toBe(14)
    expect(parseNumber('від 100')).toBeNull()
  })

  it('price in the check report: no «.0», a real fraction stays', () => {
    expect(priceText('1000.0')).toBe('1000')
    expect(priceText('1000')).toBe('1000')
    expect(priceText('1000,50')).toBe('1000.5')
    expect(priceText('від 100')).toBe('від 100')
    expect(priceText('')).toBe('')
  })

  it('model: the template label exactly, else a mention (→ review), else none', () => {
    expect(matchModel('Ford Ranger (2006–2012)', dicts.models)).toMatchObject({ exact: true })
    expect(matchModel('ford ranger (2006-2012)', dicts.models)).toMatchObject({ exact: true })
    const guess = matchModel('Ranger 2008', dicts.models)
    expect(guess?.exact).toBe(false)
    expect(guess?.model.label).toBe('Ford Ranger (2006–2012)')
    expect(matchModel('Ranger', dicts.models)).toBeNull() // two generations, nothing decides
    expect(matchModel('Lada Niva', dicts.models)).toBeNull()
  })
})

describe('new rows', () => {
  it('a full row → new product: type, side, category, defaults', () => {
    const p = parseRow(ROW, ctx())
    expect(p.kind).toBe('new')
    if (p.kind !== 'new') return
    expect(p.errors).toEqual([])
    expect(p.data).toMatchObject({
      partTypeName: 'Двері',
      position: 'front-left',
      modelId: modelId('Nissan Navara D40 (2005–2015)'),
      price: 6500,
      warrantyDays: 14,
      quantity: 1,
      pickupPointId: 1,
      isOriginal: 'оригінал',
      conditionText: 'Без вм’ятин.',
      reviewReasons: [],
    })
    expect(p.folder).toBe('1')
  })

  it('missing required, model not found, bad numbers and lists → errors', () => {
    const p = parseRow(
      {
        'Назва *': 'Двері передні ліві',
        'Авто *': 'Lada Niva',
        'Ціна, грн *': '0',
        'Стан *': 'Новенький',
        'Гарантія, днів *': 'місяць',
        'Де лежить': 'Київ',
      },
      ctx(),
    )
    const codes = p.errors.map((e) => e.code).sort()
    expect(codes).toEqual(
      [
        'missing_description',
        'model_unknown',
        'bad_price',
        'bad_condition',
        'bad_warranty',
        'bad_pickup',
      ].sort(),
    )
  })

  it('tyres need no model (Р49)', () => {
    const row: Record<string, string> = { ...ROW, 'Назва *': 'Шини 235/75 R15' }
    delete row['Авто *']
    const p = parseRow(row, ctx())
    expect(p.errors).toEqual([])
  })

  it('type or side not recognized, model from text → warnings, on review', () => {
    const p = parseRow({ ...ROW, 'Назва *': 'Двері', 'Авто *': 'Navara D40' }, ctx())
    if (p.kind !== 'new') throw new Error('new')
    expect(p.errors).toEqual([])
    expect(p.warnings.map((w) => w.code).sort()).toEqual(['model_guess', 'side_unknown'])
    expect(p.data.reviewReasons.sort()).toEqual(['markup', 'model'])
  })

  it('v4: OEM «a; b; c» → OEM a, cross b, c (Р56); v5 — all OEM', () => {
    const row = { ...ROW, 'OEM-номер': '80101EB330; 80101EB33A; X1' }
    const v4 = parseRow(row, ctx({ hasCrossColumn: false }))
    const v5 = parseRow(row, ctx())
    if (v4.kind !== 'new' || v5.kind !== 'new') throw new Error('new')
    expect([v4.data.oem, v4.data.cross]).toEqual([['80101EB330'], ['80101EB33A', 'X1']])
    expect(v5.data.oem).toHaveLength(3)
  })

  it('also fits: several models, unknown → review; characteristics by category', () => {
    const p = parseRow(
      {
        ...ROW,
        'Назва *': 'Двигун 2.5 dCi',
        'Також підходить на': 'Nissan Pathfinder R51 (2005–2015); Марс',
        "Об'єм, л *": '2.5',
        'Паливо *': 'Дизель',
        'Код двигуна * (для двигуна)': 'YD25DDTi',
        Колір: 'сірий',
      },
      ctx({ sheet: 'Двигуни' }),
    )
    if (p.kind !== 'new') throw new Error('new')
    expect(p.data.alsoFits.map((m) => m.label)).toEqual(['Nissan Pathfinder R51 (2005–2015)'])
    expect(p.warnings.map((w) => w.code)).toContain('also_fits_unknown')
    expect(p.data.specValues).toEqual([
      { key: 'volume', label: "Об'єм", value: '2.5' },
      { key: 'fuel', label: 'Паливо', value: 'дизель' },
      { key: 'engineCode', label: 'Код двигуна', value: 'YD25DDTi' },
    ])
    expect(p.data.specs).toEqual([{ label: 'Колір', value: 'сірий' }])
  })

  it("Excel date in «Об'єм» → error of the row; out of limits → error (owner 17.12)", () => {
    const engine = { ...ROW, 'Назва *': 'Двигун 2.5 dCi', 'Паливо *': 'Дизель' }
    const date = parseRow({ ...engine, "Об'єм, л *": '46144' }, ctx({ sheet: 'Двигуни' }))
    expect(date.errors.map((e) => e.code)).toEqual(['spec_range'])
    expect(date.errors[0].text).toContain('схоже, Excel перетворив значення на дату')
    const big = parseRow({ ...engine, "Об'єм, л *": '25' }, ctx({ sheet: 'Двигуни' }))
    expect(big.errors[0].text).toBe("«Об'єм»: «25» — поза межами 0.5–8 л.")
    for (const ok of ['2.5', '0.5', '8', '3,0'])
      expect(parseRow({ ...engine, "Об'єм, л *": ok }, ctx({ sheet: 'Двигуни' })).errors).toEqual(
        [],
      )
    // the same in an update row (Паливна апаратура has «Об'єм» too)
    const upd = parseRow(
      { Артикул: 'FR06-0001', "Об'єм, л *": '46144' },
      ctx({ current: CURRENT, productCategoryId: 6 }),
    )
    expect(upd.errors.map((e) => e.code)).toEqual(['spec_range'])
  })

  it('«цифри.0» in OEM, cross, engine code → a warning, the value without «.0»', () => {
    const p = parseRow(
      {
        ...ROW,
        'Назва *': 'Двигун 2.5 dCi',
        "Об'єм, л *": '2.5',
        'Паливо *': 'Дизель',
        'Код двигуна * (для двигуна)': '5131153.0',
        'OEM-номер': '5131153.0; 80101EB330',
        'Крос-номери': '4496218.00; 1.5',
      },
      ctx({ sheet: 'Двигуни' }),
    )
    if (p.kind !== 'new') throw new Error('new')
    expect(p.errors).toEqual([])
    expect(p.data.oem).toEqual(['5131153', '80101EB330'])
    expect(p.data.cross).toEqual(['4496218', '1.5'])
    expect(p.data.specValues.find((v) => v.key === 'engineCode')?.value).toBe('5131153')
    expect(p.warnings.filter((w) => w.code === 'code_trailing_zero')).toHaveLength(3)
    // v4 (no cross column): stripped before the split OEM / cross
    const v4 = parseRow(
      { ...ROW, 'OEM-номер': '5131153.0; 4496218.0' },
      ctx({ hasCrossColumn: false }),
    )
    if (v4.kind !== 'new') throw new Error('new')
    expect([v4.data.oem, v4.data.cross]).toEqual([['5131153'], ['4496218']])
    const upd = parseRow(
      { Артикул: 'FR06-0001', 'OEM-номер': '5131153.0' },
      ctx({ current: CURRENT }),
    )
    if (upd.kind !== 'update') throw new Error('update')
    expect(upd.data.oem).toEqual(['5131153'])
    expect(upd.warnings.map((w) => w.code)).toContain('code_trailing_zero')
  })

  it('article: template code DLS-… → new with a note; a stray value → error', () => {
    expect(parseRow({ ...ROW, Артикул: 'DLS-10001' }, ctx()).notes[0]?.code).toBe('template_code')
    expect(parseRow({ ...ROW, Артикул: 'abc' }, ctx()).errors[0]?.code).toBe('bad_sku')
  })
})

const CURRENT: CurrentProduct = {
  id: 7,
  sku: 'FR06-0001',
  updatedAt: '2026-12-01T10:00:00.000Z',
  name: 'Двері передні ліві',
  modelId: modelId('Ford Ranger (2006–2012)'),
  price: 6000,
  conditionLabel: 'Б/в',
  conditionText: 'Ціла',
  warrantyDays: 14,
  oem: ['1'],
  cross: [],
  alsoFits: [],
  pickupPointId: 1,
  isOriginal: 'оригінал',
  donorLabel: null,
  donorYear: null,
  specValues: [],
}

describe('empty rows (owner 13.12)', () => {
  it('a new row without Назва, Авто, Ціна, Опис, Папка → skipped, not an error', () => {
    const p = parseRow({ Артикул: 'DLS-20013', 'Стан *': 'Новий', 'Гарантія, днів *': '14' }, ctx())
    expect(p.kind).toBe('skip')
    expect(p.errors).toEqual([])
    expect(p.notes.map((n) => n.code)).toEqual(['empty_row'])
  })

  it('any one of them filled → a new row with its errors', () => {
    const p = parseRow({ 'Папка з фото': '7', 'Стан *': 'Новий' }, ctx())
    expect(p.kind).toBe('new')
    expect(p.errors.map((e) => e.code)).toContain('missing_name')
  })

  it('an update needs only the article — the rule does not apply', () => {
    const p = parseRow({ Артикул: 'FR06-0001', 'Стан *': 'Новий' }, ctx({ current: CURRENT }))
    expect(p.kind).toBe('update')
  })
})

describe('updates (Р43, owner 12.12)', () => {
  it('only filled cells change; «поточне → нове»; article, stock, photos never', () => {
    const p = parseRow(
      { Артикул: 'fr06-0001', 'Ціна, грн *': '6500', Кількість: '3', 'Папка з фото': '5' },
      ctx({ current: CURRENT }),
    )
    if (p.kind !== 'update') throw new Error('update')
    expect(p.sku).toBe('FR06-0001')
    expect(p.data).toEqual({ price: 6500 })
    expect(p.diff).toEqual([{ field: 'price', label: 'Ціна', from: '6000', to: '6500' }])
    expect(p.notes.map((n) => n.code).sort()).toEqual(['photos_ignored', 'quantity_ignored'])
    expect(p.baseUpdatedAt).toBe(CURRENT.updatedAt)
  })

  it('no actual change → empty diff (skipped)', () => {
    const p = parseRow({ Артикул: 'FR06-0001', 'Ціна, грн *': '6000.0' }, ctx({ current: CURRENT }))
    if (p.kind !== 'update') throw new Error('update')
    expect(p.diff).toEqual([])
  })

  it('not found / former article → error', () => {
    expect(parseRow({ Артикул: 'FR06-0099', 'Ціна, грн *': '1' }, ctx()).errors[0]?.code).toBe(
      'sku_not_found',
    )
    const renamed = parseRow(
      { Артикул: 'FR06-0099', 'Ціна, грн *': '1' },
      ctx({ renamedTo: 'FR06-0100' }),
    )
    expect(renamed.errors[0]?.text).toContain('FR06-0100')
  })

  it('diff of lists and donor', () => {
    const d = diffOf(
      CURRENT,
      { oem: ['1'], cross: ['2'], donor: { label: '17', year: 2009 } },
      dicts,
    )
    expect(d.map((x) => x.field)).toEqual(['cross', 'donor'])
  })
})

describe('row identity (ARCH §4.2, §4.4)', () => {
  it('key ignores the article, column order and «.0»; equal rows get #1, #2', () => {
    const a = { Артикул: 'DLS-1', 'Назва *': 'Фара', 'Ціна, грн *': '100.0' }
    const b = { 'Ціна, грн *': '100', 'Назва *': ' Фара ' }
    const keys = rowKeys([a, b, { 'Назва *': 'Інше' }])
    expect(keys[0].split('#')[0]).toBe(keys[1].split('#')[0])
    expect(keys.map((k) => k.split('#')[1])).toEqual(['1', '2', '1'])
  })

  it('similar: name (case, spaces) + model + price', () => {
    expect(similarKey('Фара  ліва', 3, 100)).toBe(similarKey('фара ліва', 3, 100))
    expect(similarKey('Фара ліва', 3, 100)).not.toBe(similarKey('Фара ліва', 4, 100))
  })
})

// The client's filled v4 (git-ignored): runs only where the file is present.
const CLIENT_V4 = 'docs/products/private/DLSAuto_tovary_shablon_v4.xlsx'

describe.skipIf(!existsSync(CLIENT_V4))('the client v4 table (61 rows)', () => {
  it('parses every row; the 61st is the stray «Стан» in an empty row', () => {
    const t = readImportTable(readFileSync(CLIENT_V4))
    if (!t.ok) throw new Error(t.reason)
    expect(t.rows).toHaveLength(61)
    const parsed = t.rows.map((r) => ({
      r,
      p: parseRow(r.raw, ctx({ sheet: r.sheet, hasCrossColumn: false })),
    }))
    // The stray row (only «Стан») is an empty row — skipped, not an error.
    const skipped = parsed.filter((x) => x.p.kind === 'skip')
    expect(skipped.map((x) => `${x.r.sheet}:${x.r.rowNumber}`)).toEqual(['Двигун і навісне:14'])
    expect(parsed.filter((x) => x.p.kind === 'new')).toHaveLength(60)
    const report = parsed.map(
      (x) =>
        `${x.r.sheet}:${x.r.rowNumber} ${x.p.errors.map((e) => e.code).join(',')} | ${x.p.warnings.map((e) => e.code).join(',')}`,
    )
    // «Об'єм» turned into an Excel date in 7 engines (owner 17.12) — errors of the rows.
    const dates = parsed.filter((x) => x.p.errors.some((e) => e.code === 'spec_range'))
    expect(dates.map((x) => x.r.rowNumber)).toEqual([2, 3, 7, 9, 10, 12, 13])
    expect(dates.every((x) => x.p.errors.some((e) => e.text.includes('Excel перетворив')))).toBe(
      true,
    )
    // Most rows are clean: other errors only where the table really lacks something.
    const withErrors = parsed.filter((x) => x.p.errors.some((e) => e.code !== 'spec_range'))
    if (process.env.PRINT_CLIENT_REPORT) console.log(report.join('\n'))
    expect(withErrors.length, report.join('\n')).toBeLessThanOrEqual(5)
  })
})

describe('type picked in the report (owner 13.12, В16)', () => {
  const typeId = (name: string) => PART_TYPES.findIndex((t) => t.name === name) + 1
  const UNKNOWN = { ...ROW, 'Назва *': 'Штуковина невідома' }

  it('not recognized, no pick → no type, a warning, on review', () => {
    const p = parseRow(UNKNOWN, ctx())
    if (p.kind !== 'new') throw new Error('new')
    expect(p.errors).toEqual([])
    expect(p.data.partTypeId).toBeNull()
    expect(p.warnings.map((w) => w.code)).toContain('type_unknown')
    expect(p.data.reviewReasons).toContain('markup')
  })

  it('picked → the type and its category; not on review by type', () => {
    const p = parseRow(UNKNOWN, ctx({ manualTypeId: typeId('Двигун у зборі') }))
    if (p.kind !== 'new') throw new Error('new')
    expect(p.data.partTypeName).toBe('Двигун у зборі')
    expect(p.data.manualTypeId).toBe(typeId('Двигун у зборі'))
    expect(p.data.categoryId).not.toBeNull()
    expect(p.warnings.map((w) => w.code)).not.toContain('type_unknown')
    expect(p.data.reviewReasons).toEqual([])
    expect(p.notes.map((n) => n.code)).toContain('type_manual')
  })

  it('picked type needs a side the name has not → still on review by side', () => {
    const p = parseRow(UNKNOWN, ctx({ manualTypeId: typeId('Двері') }))
    if (p.kind !== 'new') throw new Error('new')
    expect(p.data.partTypeName).toBe('Двері')
    expect(p.warnings.map((w) => w.code)).toContain('side_unknown')
    expect(p.data.reviewReasons).toEqual(['markup'])
  })

  it('a recognized type wins over a stale pick', () => {
    const p = parseRow(ROW, ctx({ manualTypeId: typeId('Двигун у зборі') }))
    if (p.kind !== 'new') throw new Error('new')
    expect(p.data.partTypeName).toBe('Двері')
    expect(p.data.manualTypeId).toBeNull()
  })
})

describe('stored values as the table writes them (26.2b)', () => {
  it('«Стан» and «Оригінал / аналог» of a product compare with the table labels', () => {
    expect(tableLabelOf(CONDITION_VALUE, 'used')).toBe('Б/в')
    expect(tableLabelOf(CONDITION_VALUE, 'used_checked')).toBe('Б/в, перевірений')
    expect(tableLabelOf(ORIGINAL_VALUE, 'analog')).toBe('аналог')
    expect(tableLabelOf(CONDITION_VALUE, null)).toBeNull()
    const cur: CurrentProduct = {
      id: 1,
      sku: 'FR06-0001',
      updatedAt: '2026-12-13T00:00:00.000Z',
      name: 'Фара ліва',
      modelId: null,
      price: 100,
      conditionLabel: tableLabelOf(CONDITION_VALUE, 'used'),
      conditionText: '',
      warrantyDays: 14,
      oem: [],
      cross: [],
      alsoFits: [],
      pickupPointId: null,
      isOriginal: tableLabelOf(ORIGINAL_VALUE, 'original'),
      donorLabel: null,
      donorYear: null,
      specValues: [],
    }
    expect(diffOf(cur, { conditionLabel: 'Б/в', isOriginal: 'оригінал' }, dicts)).toEqual([])
  })
})
