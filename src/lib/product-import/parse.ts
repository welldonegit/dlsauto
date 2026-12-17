import { createHash } from 'node:crypto'

import { decideGeneration, mentionsName, type ModelLite } from '@/integrations/prom/model'
import type { Position, PositionRule } from '@/lib/rules/position'
import { SKU_RE } from '@/lib/rules/sku'

import { commonColumn, headerKey, type CommonColumn } from './columns'
import { nameKey } from './names'
import { detectPosition, detectType, type TypeDictionary } from './part-type'
import { CONDITION_LABELS, ORIGINAL_LABELS } from './template'

/**
 * One row of a client table → what the import would do with it (batch 26,
 * session 26.2a, ARCH §4, Р43, Р54, Р56). Pure: the dictionaries and the
 * products to update come in, nothing is read or written here.
 *
 * - «Артикул» in the site format (`SKU_RE`) — an update of that product; a
 *   template code `DLS-…` or empty — a new product (Р65: the site sets the
 *   article); anything else — an error.
 * - New row: the required columns (Назва, Авто, Ціна, Стан, Опис, Гарантія; Авто
 *   not for tyres / disks, Р49), the model from the template list (or found in
 *   the text → «на перевірку»), the type and side from the name (Р54), the
 *   category from the type (Р7), characteristics by the category template.
 * - Update: only the article is required; only filled and allowed cells count
 *   (an empty cell erases nothing, Р43); never the article, KeyCRM link, stock,
 *   reserve, status, photos, receipt date; type / side are not re-read from
 *   the name (as a manual edit of the name in the card).
 */

export type Msg = { code: string; text: string }

export type ModelRef = ModelLite & {
  id: number
  label: string
  generation: string | null
}

export type SpecRef = {
  key: string
  name: string
  unit: string | null
  type: 'text' | 'number' | 'select'
  required: boolean
  /** Part type ids the spec is required for; empty — for all. */
  requiredForTypes: number[]
  options: string[]
}

export type CategoryRef = { id: number; name: string; slug: string; specs: SpecRef[] }

export type PickupRef = { id: number; name: string; isDefault: boolean }

export type ImportDicts = {
  types: TypeDictionary
  /** Part type id → category id. */
  typeCategory: Map<number, number>
  categories: Map<number, CategoryRef>
  models: ModelRef[]
  pickupPoints: PickupRef[]
}

/** Category slug of tyres / disks: model not required (Р49). */
const TYRES_CATEGORY = 'shyny-ta-dysky'

export type SpecValue = { key: string; label: string; value: string }

/** A new product, as it would be created (ids of the dictionaries). */
export type NewProductData = {
  name: string
  modelId: number | null
  modelLabel: string | null
  price: number | null
  conditionLabel: string | null
  conditionText: string
  warrantyDays: number | null
  oem: string[]
  cross: string[]
  alsoFits: { id: number; label: string }[]
  quantity: number
  pickupPointId: number | null
  pickupPointName: string | null
  isOriginal: 'оригінал' | 'аналог'
  donor: { label: string; year: number | null } | null
  partTypeId: number | null
  partTypeName: string | null
  categoryId: number | null
  position: Position | null
  specValues: SpecValue[]
  specs: { label: string; value: string }[]
  reviewReasons: string[]
  /** The type picked in the report (В16); null — from the name or none. */
  manualTypeId?: number | null
}

/** Fields an update may change (the cells that are filled). */
export type UpdateData = {
  name?: string
  modelId?: number
  price?: number
  conditionLabel?: string
  conditionText?: string
  warrantyDays?: number
  oem?: string[]
  cross?: string[]
  alsoFits?: number[]
  pickupPointId?: number
  isOriginal?: 'оригінал' | 'аналог'
  donor?: { label: string; year: number | null }
  specValues?: SpecValue[]
}

/** The product an update row points to, as it is now (for «поточне → нове»). */
export type CurrentProduct = {
  id: number
  sku: string
  updatedAt: string
  name: string
  modelId: number | null
  price: number | null
  conditionLabel: string | null
  conditionText: string
  warrantyDays: number | null
  oem: string[]
  cross: string[]
  alsoFits: number[]
  pickupPointId: number | null
  isOriginal: string | null
  donorLabel: string | null
  donorYear: number | null
  specValues: SpecValue[]
}

export type DiffLine = { field: string; label: string; from: string; to: string }

export type ParsedRow =
  | {
      kind: 'new'
      data: NewProductData
      folder: string
      errors: Msg[]
      warnings: Msg[]
      notes: Msg[]
    }
  | {
      kind: 'update'
      sku: string
      data: UpdateData
      productId: number | null
      baseUpdatedAt: string | null
      diff: DiffLine[]
      errors: Msg[]
      warnings: Msg[]
      notes: Msg[]
    }
  | {
      /** A new row with none of the key cells filled — skipped, not an error (owner 13.12). */
      kind: 'skip'
      errors: Msg[]
      warnings: Msg[]
      notes: Msg[]
    }

// ------------------------------------------------------------------- values

/** «Стан» of the table (template list) ↔ the product's stored value. */
export const CONDITION_VALUE = {
  'Б/в, перевірений': 'used_checked',
  'Б/в': 'used',
  'Б/в, з дефектами': 'used_defects',
  Новий: 'new',
} as const
/** «Оригінал / аналог» of the table ↔ the stored value. */
export const ORIGINAL_VALUE = { оригінал: 'original', аналог: 'analog' } as const

/**
 * A stored value as the table writes it, for «поточне → нове» (a product keeps
 * `used`, the table says «Б/в»): without it every filled «Стан» looked changed.
 */
export function tableLabelOf(
  map: Record<string, string>,
  value: string | null | undefined,
): string | null {
  if (value == null) return null
  return Object.entries(map).find(([, v]) => v === value)?.[0] ?? value
}

const err = (code: string, text: string): Msg => ({ code, text })

/** «1 000», «1000,5», «1000.0» → number; null when not a number. */
export function parseNumber(s: string): number | null {
  const t = s.replace(/[\s ]/g, '').replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/**
 * A table price as the product card shows it: «1000.0» → «1000», «1000.50» → «1000.5».
 * Not a number → the cell as typed (the check names the error itself).
 */
export function priceText(s: string): string {
  const n = parseNumber(s)
  return n == null ? s : String(n)
}

const parseInt0 = (s: string) => {
  const n = parseNumber(s)
  return n != null && Number.isInteger(n) ? n : null
}

/** Several values in a cell: «;» (and new lines) separate them. */
export function splitList(s: string): string[] {
  return s
    .split(/[;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
}

/**
 * Values Excel spoils (owner 17.12, STAGE_TAILS_1712), by the characteristic
 * templates (`categories.specTemplate`). «Об'єм» (`volume`, л — «Двигуни»,
 * «Навісні агрегати», «Паливна апаратура»): outside the limits the row is an
 * error — «2.5» typed into a date cell comes as its serial (46144).
 */
export const SPEC_LIMITS: Record<string, { min: number; max: number; unit: string }> = {
  volume: { min: 0.5, max: 8, unit: 'л' },
}
/** Excel date serials of 1982–2064: a «number» in this range is a date cell. */
const EXCEL_DATE_SERIAL = { min: 30000, max: 60000 }

/** Text characteristics that are codes: «5131153.0» → «5131153» (Excel float). */
export const CODE_SPEC_KEYS = new Set(['engineCode'])

/** «5131153.0» — a code Excel read as a number and wrote back with «.0». */
const TRAILING_ZERO_RE = /^(\d+)\.0+$/

/**
 * Codes (OEM, cross, engine code) without the «.0» Excel adds to a code made
 * only of digits; each fix is a warning of the row.
 */
export function codesWithoutZero(list: string[], label: string, warnings: Msg[]): string[] {
  return list.map((v) => {
    const m = TRAILING_ZERO_RE.exec(v)
    if (!m) return v
    warnings.push(
      err('code_trailing_zero', `${label}: «${v}» → «${m[1]}» — Excel додав «.0», прибрано.`),
    )
    return m[1]
  })
}

/** Error text for a number outside its limits; null — within. */
export function specLimitError(name: string, key: string, raw: string, n: number): string | null {
  const lim = SPEC_LIMITS[key]
  if (!lim || (n >= lim.min && n <= lim.max)) return null
  const range = `${lim.min}–${lim.max} ${lim.unit}`
  if (Number.isInteger(n) && n >= EXCEL_DATE_SERIAL.min && n <= EXCEL_DATE_SERIAL.max)
    return `«${name}»: «${raw}» — схоже, Excel перетворив значення на дату. Введіть число (${range}), напр. 2.5, і задайте клітинці текстовий формат.`
  return `«${name}»: «${raw}» — поза межами ${range}.`
}

const textKey = (s: string) => nameKey(s).replace(/[–—]/g, '-')

/**
 * Model from the «Авто» cell: the label of the template list (exact, case and
 * dash insensitive) — `exact`; otherwise a model whose name the text mentions,
 * the generation decided by index / years as in the Prom import (Р79) —
 * `guess` (the row goes to review); otherwise none.
 */
export function matchModel(
  text: string,
  models: ModelRef[],
): { model: ModelRef; exact: boolean } | null {
  const key = textKey(text)
  const exact = models.find((m) => textKey(m.label) === key)
  if (exact) return { model: exact, exact: true }
  const named = models.filter((m) => mentionsName(text, m.name))
  if (!named.length) return null
  const brands = new Set(named.map((m) => `${m.brand}\u0001${m.name}`))
  if (brands.size > 1) {
    // «Ranger / BT-50» — several models named; the one whose brand is written too.
    const withBrand = named.filter((m) => mentionsName(text, m.brand))
    const pairs = new Set(withBrand.map((m) => `${m.brand}\u0001${m.name}`))
    if (pairs.size !== 1) return null
    return pick(withBrand, text, models)
  }
  return pick(named, text, models)
}

function pick(
  gens: ModelRef[],
  text: string,
  models: ModelRef[],
): { model: ModelRef; exact: boolean } | null {
  if (gens.length === 1) return { model: gens[0], exact: false }
  const d = decideGeneration(gens, [text], models)
  return d.gen ? { model: d.gen as ModelRef, exact: false } : null
}

function matchCondition(s: string): string | null {
  const k = textKey(s)
  return CONDITION_LABELS.find((c) => textKey(c) === k) ?? null
}

function matchOriginal(s: string): 'оригінал' | 'аналог' | null {
  const k = textKey(s)
  return (ORIGINAL_LABELS.find((c) => textKey(c) === k) as 'оригінал' | 'аналог') ?? null
}

// --------------------------------------------------------------- the columns

type Cells = {
  common: Partial<Record<CommonColumn, string>>
  /** Category columns: header → value. */
  other: [string, string][]
}

export function rowCells(raw: Record<string, string>): Cells {
  const common: Partial<Record<CommonColumn, string>> = {}
  const other: [string, string][] = []
  for (const [h, v] of Object.entries(raw)) {
    const value = v.trim()
    if (!value) continue
    const c = commonColumn(h)
    if (c) {
      if (common[c] == null) common[c] = value
    } else other.push([h, value])
  }
  return { common, other }
}

/** The category column a characteristic of the template is written in. */
function specFor(header: string, specs: SpecRef[]): SpecRef | null {
  const k = headerKey(header)
  return (
    specs.find(
      (s) => headerKey(s.name) === k || (s.unit != null && headerKey(`${s.name}, ${s.unit}`) === k),
    ) ?? null
  )
}

function readSpecs(
  other: [string, string][],
  category: CategoryRef | null,
  typeId: number | null,
  warnings: Msg[],
  errors: Msg[],
  forUpdate: boolean,
): { specValues: SpecValue[]; specs: { label: string; value: string }[] } {
  const specValues: SpecValue[] = []
  const specs: { label: string; value: string }[] = []
  for (const [header, value] of other) {
    const spec = category ? specFor(header, category.specs) : null
    if (!spec) {
      specs.push({ label: header.replace(/\*.*$/, '').trim() || header, value })
      continue
    }
    let v = value
    if (spec.type === 'number') {
      const n = parseNumber(value)
      if (n == null) warnings.push(err('spec_number', `«${spec.name}»: «${value}» — не число.`))
      else {
        const bad = specLimitError(spec.name, spec.key, value, n)
        if (bad) errors.push(err('spec_range', bad))
        v = String(n)
      }
    } else if (spec.type === 'text' && CODE_SPEC_KEYS.has(spec.key)) {
      v = codesWithoutZero([value], `«${spec.name}»`, warnings)[0]
    } else if (spec.type === 'select' && spec.options.length) {
      const opt = spec.options.find((o) => textKey(o) === textKey(value))
      if (opt) v = opt
      else
        warnings.push(
          err(
            'spec_option',
            `«${spec.name}»: «${value}» немає в списку (${spec.options.join(', ')}).`,
          ),
        )
    }
    specValues.push({ key: spec.key, label: spec.name, value: v })
  }
  if (!forUpdate && category && typeId != null) {
    for (const s of category.specs) {
      const required =
        s.required && (s.requiredForTypes.length === 0 || s.requiredForTypes.includes(typeId))
      if (required && !specValues.some((x) => x.key === s.key))
        warnings.push(err('spec_missing', `Не заповнено характеристику «${s.name}».`))
    }
  }
  return { specValues, specs }
}

// --------------------------------------------------------------------- parse

export const TEMPLATE_CODE_RE = /^DLS-\d+$/i

export type RowContext = {
  dicts: ImportDicts
  /** The sheet has «Крос-номери» (v5 / site); v4 has not — OEM «a; b» → OEM a, cross b (Р56). */
  hasCrossColumn: boolean
  /** Sheet name — a v5 / site sheet is a category: the hint when the type is not found. */
  sheet: string
  /** The product of an update row by its current article (null — not found). */
  current: CurrentProduct | null
  /** The article is a former one of this product (found in `previousSkus`). */
  renamedTo: string | null
  /** Category of the update's product (its characteristics). */
  productCategoryId: number | null
  /**
   * Part type the manager picked in the report for a row whose type was not
   * recognized (owner 13.12, В16). Used only when the name gives no type.
   */
  manualTypeId?: number | null
}

/** Is this «Артикул» value an update (site article) — upper-cased. */
export function updateSku(raw: string | undefined): string | null {
  const s = (raw ?? '').trim().toUpperCase()
  return s && SKU_RE.test(s) ? s : null
}

/** A new row with none of these filled is an empty row. */
export const EMPTY_ROW_KEYS: CommonColumn[] = ['name', 'model', 'price', 'description', 'folder']

export function parseRow(raw: Record<string, string>, ctx: RowContext): ParsedRow {
  const { common, other } = rowCells(raw)
  const skuCell = common.sku ?? ''
  const sku = updateSku(skuCell)
  if (sku) return parseUpdate(sku, common, other, ctx)
  // An empty new row (owner 13.12): none of «Назва», «Авто», «Ціна», «Опис»,
  // «Папка з фото» — e.g. only «Стан» left in a template row. Skipped with a
  // note, not an error; updates are not affected (there only the article counts).
  if (EMPTY_ROW_KEYS.every((k) => !common[k]))
    return {
      kind: 'skip',
      errors: [],
      warnings: [],
      notes: [err('empty_row', 'Порожній рядок — пропущено.')],
    }
  const notes: Msg[] = []
  const errors: Msg[] = []
  if (skuCell && TEMPLATE_CODE_RE.test(skuCell))
    notes.push(
      err('template_code', `«${skuCell}» — код шаблону: буде новий товар, артикул поставить сайт.`),
    )
  else if (skuCell)
    errors.push(
      err(
        'bad_sku',
        `Артикул «${skuCell}» не схожий на артикул сайту (як FR06-0001). Для нового товару залиште порожнім.`,
      ),
    )
  const parsed = parseNew(common, other, ctx)
  return { ...parsed, errors: [...errors, ...parsed.errors], notes: [...notes, ...parsed.notes] }
}

const REQUIRED: { key: CommonColumn; label: string }[] = [
  { key: 'name', label: 'Назва' },
  { key: 'model', label: 'Авто' },
  { key: 'price', label: 'Ціна' },
  { key: 'condition', label: 'Стан' },
  { key: 'description', label: 'Опис' },
  { key: 'warranty', label: 'Гарантія' },
]

function categoryOfSheet(sheet: string, dicts: ImportDicts): CategoryRef | null {
  const k = textKey(sheet)
  for (const c of dicts.categories.values()) if (textKey(c.name) === k) return c
  return null
}

function parseNew(
  common: Partial<Record<CommonColumn, string>>,
  other: [string, string][],
  ctx: RowContext,
): Extract<ParsedRow, { kind: 'new' }> {
  const { dicts } = ctx
  const errors: Msg[] = []
  const warnings: Msg[] = []
  const notes: Msg[] = []
  const review = new Set<string>()
  const name = common.name ?? ''

  // Type and side from the name (Р54), category from the type (Р7). Not
  // recognized — the manager picks the type in the report (В16); without it the
  // row is not created. A picked type is not «на перевірку» by type; the side
  // is still read from the name.
  const detected = name ? detectType(name, dicts.types) : null
  const manual =
    !detected && ctx.manualTypeId != null ? (dicts.types.byId.get(ctx.manualTypeId) ?? null) : null
  const type = detected ?? manual
  const categoryId = type ? (dicts.typeCategory.get(type.id) ?? null) : null
  const category = categoryId != null ? (dicts.categories.get(categoryId) ?? null) : null
  let position: Position | null = null
  if (manual) notes.push(err('type_manual', `Тип вибрано вручну: ${manual.name}.`))
  if (name && !type) {
    review.add('markup')
    warnings.push(
      err(
        'type_unknown',
        'Тип деталі не розпізнано за назвою — виберіть тип у звіті, без нього рядок не створюється.',
      ),
    )
  } else if (type) {
    position = detectPosition(name, type.positionRule as PositionRule)
    if (position == null) {
      review.add('markup')
      warnings.push(
        err(
          'side_unknown',
          `«${type.name}»: у назві немає сторони (${RULE_HINT[type.positionRule]}) — на перевірку.`,
        ),
      )
    }
  }
  const tyres = category?.slug === TYRES_CATEGORY

  for (const r of REQUIRED) {
    if (common[r.key]) continue
    if (r.key === 'model' && tyres) continue
    errors.push(err(`missing_${r.key}`, `Не заповнено «${r.label}».`))
  }

  // Model (Авто).
  let modelId: number | null = null
  let modelLabel: string | null = null
  if (common.model) {
    const m = matchModel(common.model, dicts.models)
    if (!m)
      errors.push(
        err(
          'model_unknown',
          `Модель «${common.model}» не знайдено. Виберіть зі списку або додайте модель у довідник.`,
        ),
      )
    else {
      modelId = m.model.id
      modelLabel = m.model.label
      if (!m.exact) {
        review.add('model')
        warnings.push(
          err(
            'model_guess',
            `Авто «${common.model}» → ${m.model.label} (не зі списку) — на перевірку.`,
          ),
        )
      }
    }
  }

  // Numbers.
  let price: number | null = null
  if (common.price) {
    price = parseNumber(common.price)
    if (price == null || price <= 0) {
      errors.push(err('bad_price', `Ціна «${common.price}» — має бути число більше нуля.`))
      price = null
    }
  }
  let warrantyDays: number | null = null
  if (common.warranty) {
    warrantyDays = parseInt0(common.warranty)
    if (warrantyDays == null || warrantyDays < 0) {
      errors.push(
        err('bad_warranty', `Гарантія «${common.warranty}» — ціле число днів, 0 — без гарантії.`),
      )
      warrantyDays = null
    }
  }
  let quantity = 1
  if (common.quantity) {
    const q = parseInt0(common.quantity)
    if (q == null || q < 1)
      errors.push(err('bad_quantity', `Кількість «${common.quantity}» — ціле число від 1.`))
    else quantity = q
  }

  let conditionLabel: string | null = null
  if (common.condition) {
    conditionLabel = matchCondition(common.condition)
    if (!conditionLabel)
      errors.push(
        err(
          'bad_condition',
          `Стан «${common.condition}» — немає в списку (${CONDITION_LABELS.join(', ')}).`,
        ),
      )
  }

  let isOriginal: 'оригінал' | 'аналог' = 'оригінал'
  if (common.original) {
    const o = matchOriginal(common.original)
    if (!o)
      errors.push(err('bad_original', `«${common.original}» — має бути «оригінал» або «аналог».`))
    else isOriginal = o
  }

  const pickup = readPickup(common.pickupPoint, dicts, errors)

  // OEM / cross. v4 has no cross column: the first OEM number is the OEM, the
  // rest after «;» are cross numbers (Р56).
  const oemList = common.oem ? codesWithoutZero(splitList(common.oem), 'OEM', warnings) : []
  let oem = oemList
  let cross = common.cross ? codesWithoutZero(splitList(common.cross), 'Крос-номери', warnings) : []
  if (!ctx.hasCrossColumn && oemList.length > 1) {
    oem = oemList.slice(0, 1)
    cross = oemList.slice(1)
  }

  const alsoFits = readAlsoFits(common.alsoFits, dicts, modelId, warnings, review)
  const donor = readDonor(common.donor, common.donorYear, errors)

  // Characteristics: by the category of the type; without a type — the sheet's
  // category (v5 / site sheets are categories), only to keep the values.
  const specCategory = category ?? categoryOfSheet(ctx.sheet, dicts)
  const { specValues, specs } = readSpecs(
    other,
    specCategory,
    type?.id ?? null,
    warnings,
    errors,
    false,
  )

  return {
    kind: 'new',
    folder: common.folder ?? '',
    errors,
    warnings,
    notes,
    data: {
      name,
      modelId,
      modelLabel,
      price,
      conditionLabel,
      conditionText: common.description ?? '',
      warrantyDays,
      oem,
      cross,
      alsoFits,
      quantity,
      pickupPointId: pickup?.id ?? null,
      pickupPointName: pickup?.name ?? null,
      isOriginal,
      donor,
      partTypeId: type?.id ?? null,
      partTypeName: type?.name ?? null,
      categoryId,
      position,
      specValues,
      specs,
      reviewReasons: [...review],
      manualTypeId: manual?.id ?? null,
    },
  }
}

const RULE_HINT: Record<string, string> = {
  lr: 'ліва / права',
  fb: 'передня / задня',
  seat: 'водійська / пасажирська',
  any: '',
  none: '',
}

function readPickup(cell: string | undefined, dicts: ImportDicts, errors: Msg[]): PickupRef | null {
  if (!cell) return dicts.pickupPoints.find((p) => p.isDefault) ?? null
  const p = dicts.pickupPoints.find((x) => textKey(x.name) === textKey(cell))
  if (!p) {
    errors.push(
      err(
        'bad_pickup',
        `«Де лежить»: «${cell}» — немає в списку (${dicts.pickupPoints.map((x) => x.name).join(', ')}).`,
      ),
    )
    return null
  }
  return p
}

function readAlsoFits(
  cell: string | undefined,
  dicts: ImportDicts,
  modelId: number | null,
  warnings: Msg[],
  review: Set<string>,
): { id: number; label: string }[] {
  const out: { id: number; label: string }[] = []
  for (const token of cell ? splitList(cell) : []) {
    const m = matchModel(token, dicts.models)
    if (!m) {
      review.add('model')
      warnings.push(
        err('also_fits_unknown', `«Також підходить на»: «${token}» не знайдено — на перевірку.`),
      )
      continue
    }
    if (!m.exact) {
      review.add('model')
      warnings.push(
        err(
          'also_fits_guess',
          `«Також підходить на»: «${token}» → ${m.model.label} — на перевірку.`,
        ),
      )
    }
    if (m.model.id !== modelId && !out.some((x) => x.id === m.model.id))
      out.push({ id: m.model.id, label: m.model.label })
  }
  return out
}

function readDonor(
  label: string | undefined,
  year: string | undefined,
  errors: Msg[],
): { label: string; year: number | null } | null {
  let y: number | null = null
  if (year) {
    y = parseInt0(year)
    if (y == null || y < 1980 || y > 2030) {
      errors.push(err('bad_year', `Рік авто «${year}» — чотири цифри, наприклад 2009.`))
      y = null
    }
  }
  // Without «№ авто» no donor is made (Р41); the year alone is not kept.
  return label ? { label, year: y } : null
}

// ------------------------------------------------------------------- updates

const FIELD_LABEL: Record<string, string> = {
  name: 'Назва',
  modelId: 'Авто',
  price: 'Ціна',
  conditionLabel: 'Стан',
  conditionText: 'Опис',
  warrantyDays: 'Гарантія, днів',
  oem: 'OEM-номер',
  cross: 'Крос-номери',
  alsoFits: 'Також підходить на',
  pickupPointId: 'Де лежить',
  isOriginal: 'Оригінал / аналог',
  donor: '№ авто / рік',
}

function parseUpdate(
  sku: string,
  common: Partial<Record<CommonColumn, string>>,
  other: [string, string][],
  ctx: RowContext,
): Extract<ParsedRow, { kind: 'update' }> {
  const { dicts, current } = ctx
  const errors: Msg[] = []
  const warnings: Msg[] = []
  const notes: Msg[] = []
  const base = {
    kind: 'update' as const,
    sku,
    productId: current?.id ?? null,
    baseUpdatedAt: current?.updatedAt ?? null,
    errors,
    warnings,
    notes,
  }
  if (!current) {
    errors.push(
      ctx.renamedTo
        ? err('sku_renamed', `Артикул ${sku} змінено на ${ctx.renamedTo} — вкажіть новий.`)
        : err('sku_not_found', `Товар з артикулом ${sku} не знайдено.`),
    )
    return { ...base, data: {}, diff: [] }
  }

  const data: UpdateData = {}
  if (common.name) data.name = common.name
  if (common.model) {
    const m = matchModel(common.model, dicts.models)
    if (!m || !m.exact)
      errors.push(err('model_unknown', `Модель «${common.model}» — виберіть зі списку моделей.`))
    else data.modelId = m.model.id
  }
  if (common.price) {
    const p = parseNumber(common.price)
    if (p == null || p <= 0)
      errors.push(err('bad_price', `Ціна «${common.price}» — має бути число більше нуля.`))
    else data.price = p
  }
  if (common.condition) {
    const c = matchCondition(common.condition)
    if (!c) errors.push(err('bad_condition', `Стан «${common.condition}» — немає в списку.`))
    else data.conditionLabel = c
  }
  if (common.description) data.conditionText = common.description
  if (common.warranty) {
    const w = parseInt0(common.warranty)
    if (w == null || w < 0)
      errors.push(err('bad_warranty', `Гарантія «${common.warranty}» — ціле число днів.`))
    else data.warrantyDays = w
  }
  if (common.oem) {
    const list = codesWithoutZero(splitList(common.oem), 'OEM', warnings)
    if (!ctx.hasCrossColumn && list.length > 1) {
      data.oem = list.slice(0, 1)
      data.cross = list.slice(1)
    } else data.oem = list
  }
  if (common.cross) data.cross = codesWithoutZero(splitList(common.cross), 'Крос-номери', warnings)
  if (common.alsoFits) {
    const ids: number[] = []
    for (const token of splitList(common.alsoFits)) {
      const m = matchModel(token, dicts.models)
      if (!m || !m.exact)
        errors.push(
          err(
            'also_fits_unknown',
            `«Також підходить на»: «${token}» — виберіть зі списку моделей.`,
          ),
        )
      else if (!ids.includes(m.model.id)) ids.push(m.model.id)
    }
    data.alsoFits = ids
  }
  if (common.pickupPoint) {
    const p = readPickup(common.pickupPoint, dicts, errors)
    if (p) data.pickupPointId = p.id
  }
  if (common.original) {
    const o = matchOriginal(common.original)
    if (!o)
      errors.push(err('bad_original', `«${common.original}» — має бути «оригінал» або «аналог».`))
    else data.isOriginal = o
  }
  if (common.donor || common.donorYear) {
    const d = readDonor(common.donor ?? current.donorLabel ?? undefined, common.donorYear, errors)
    if (d) data.donor = d
    else if (common.donorYear)
      warnings.push(err('donor_year_alone', 'Рік авто без «№ авто» не зберігається.'))
  }
  if (other.length) {
    const cat = categoryOfProduct(ctx)
    const { specValues, specs } = readSpecs(other, cat, null, warnings, errors, true)
    if (specValues.length) data.specValues = specValues
    for (const s of specs)
      warnings.push(
        err('spec_ignored', `Колонка «${s.label}» не належить категорії товару — не змінюється.`),
      )
  }
  if (common.quantity)
    notes.push(err('quantity_ignored', 'Кількість не оновлюється: залишок веде KeyCRM.'))
  if (common.folder) notes.push(err('photos_ignored', 'Фото при оновленні не змінюються.'))

  return { ...base, data, diff: errors.length ? [] : diffOf(current, data, dicts) }
}

function categoryOfProduct(ctx: RowContext): CategoryRef | null {
  return ctx.productCategoryId != null
    ? (ctx.dicts.categories.get(ctx.productCategoryId) ?? null)
    : null
}

const list = (xs: string[]) => xs.join('; ')
const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x.trim() === b[i]?.trim())

/** «поточне → нове» of the cells that change something; empty — no changes. */
export function diffOf(cur: CurrentProduct, d: UpdateData, dicts: ImportDicts): DiffLine[] {
  const out: DiffLine[] = []
  const modelLabel = (id: number | null) =>
    id == null ? '—' : (dicts.models.find((m) => m.id === id)?.label ?? `#${id}`)
  const pickupName = (id: number | null) =>
    id == null ? '—' : (dicts.pickupPoints.find((p) => p.id === id)?.name ?? `#${id}`)
  const push = (field: string, from: string, to: string) => {
    if (from !== to) out.push({ field, label: FIELD_LABEL[field] ?? field, from: from || '—', to })
  }
  if (d.name != null) push('name', cur.name, d.name)
  if (d.modelId != null) push('modelId', modelLabel(cur.modelId), modelLabel(d.modelId))
  if (d.price != null) push('price', cur.price == null ? '' : String(cur.price), String(d.price))
  if (d.conditionLabel != null) push('conditionLabel', cur.conditionLabel ?? '', d.conditionLabel)
  if (d.conditionText != null) push('conditionText', cur.conditionText, d.conditionText)
  if (d.warrantyDays != null)
    push(
      'warrantyDays',
      cur.warrantyDays == null ? '' : String(cur.warrantyDays),
      String(d.warrantyDays),
    )
  if (d.oem && !sameList(cur.oem, d.oem)) push('oem', list(cur.oem), list(d.oem))
  if (d.cross && !sameList(cur.cross, d.cross)) push('cross', list(cur.cross), list(d.cross))
  if (d.alsoFits) {
    const from = cur.alsoFits.map(modelLabel)
    const to = d.alsoFits.map(modelLabel)
    if (!sameList([...from].sort(), [...to].sort())) push('alsoFits', list(from), list(to))
  }
  if (d.pickupPointId != null)
    push('pickupPointId', pickupName(cur.pickupPointId), pickupName(d.pickupPointId))
  if (d.isOriginal != null) push('isOriginal', cur.isOriginal ?? '', d.isOriginal)
  if (d.donor) {
    const from = [cur.donorLabel, cur.donorYear].filter((x) => x != null && x !== '').join(', ')
    const to = [d.donor.label, d.donor.year ?? cur.donorYear]
      .filter((x) => x != null && x !== '')
      .join(', ')
    push('donor', from, to)
  }
  for (const s of d.specValues ?? []) {
    const was = cur.specValues.find((x) => x.key === s.key)?.value ?? ''
    if (was !== s.value)
      out.push({ field: `spec:${s.key}`, label: s.label, from: was || '—', to: s.value })
  }
  return out
}

// -------------------------------------------------------------- row identity

const NUMBER_TAIL = /^(-?\d+)\.0+$/

/**
 * Row key without its occurrence number (ARCH §4.2): sha256 of the row's
 * values except «Артикул» — header by {@link headerKey}, value trimmed, spaces
 * collapsed, NFC, «1000.0» = «1000»; sorted, so column order does not matter.
 */
export function rowHash(raw: Record<string, string>): string {
  const pairs: [string, string][] = []
  for (const [h, v] of Object.entries(raw)) {
    if (commonColumn(h) === 'sku') continue
    const value = v.normalize('NFC').trim().replace(/\s+/g, ' ').replace(NUMBER_TAIL, '$1')
    if (value) pairs.push([headerKey(h), value])
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return createHash('sha256').update(JSON.stringify(pairs)).digest('hex')
}

/** `rowKey` of every row: hash + «#k», k — the occurrence among equal rows (table order). */
export function rowKeys(raws: Record<string, string>[]): string[] {
  const seen = new Map<string, number>()
  return raws.map((raw) => {
    const h = rowHash(raw)
    const k = (seen.get(h) ?? 0) + 1
    seen.set(h, k)
    return `${h}#${k}`
  })
}

/** Similarity key (ARCH §4.4): name + model + price, normalized. */
export function similarKey(name: string, modelId: number | null, price: number | null): string {
  return `${textKey(name)}\u0001${modelId ?? ''}\u0001${price ?? ''}`
}
