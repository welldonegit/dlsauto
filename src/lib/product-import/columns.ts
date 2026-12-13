import { nameKey } from './names'

/**
 * Columns of the client's import tables (batch 26, Р54/Р56, ARCH §10). Read by
 * header, never by position: v4, v5 and the site template (v5 + «Папка з фото»,
 * «Артикул» empty for a new product) share the common columns; v4 has no
 * «Крос-номери», the site template adds «Папка з фото». Category columns (spec
 * values) follow the common ones and are mapped from 26.2.
 */
export type CommonColumn =
  | 'sku'
  | 'folder'
  | 'name'
  | 'model'
  | 'price'
  | 'condition'
  | 'description'
  | 'warranty'
  | 'oem'
  | 'cross'
  | 'alsoFits'
  | 'quantity'
  | 'pickupPoint'
  | 'original'
  | 'donor'
  | 'donorYear'

/** Header text of the site template, in column order. `*` — required for a new row. */
export const COMMON_HEADERS: { key: CommonColumn; header: string; width: number }[] = [
  { key: 'sku', header: 'Артикул', width: 12 },
  { key: 'folder', header: 'Папка з фото', width: 16 },
  { key: 'name', header: 'Назва *', width: 40 },
  { key: 'model', header: 'Авто *', width: 34 },
  { key: 'price', header: 'Ціна, грн *', width: 11 },
  { key: 'condition', header: 'Стан *', width: 18 },
  { key: 'description', header: 'Опис *', width: 60 },
  { key: 'warranty', header: 'Гарантія, днів *', width: 14 },
  { key: 'oem', header: 'OEM-номер', width: 20 },
  { key: 'cross', header: 'Крос-номери / замінники', width: 28 },
  { key: 'alsoFits', header: 'Також підходить на', width: 50 },
  { key: 'quantity', header: 'Кількість', width: 10 },
  { key: 'pickupPoint', header: 'Де лежить', width: 13 },
  { key: 'original', header: 'Оригінал / аналог', width: 16 },
  { key: 'donor', header: '№ авто', width: 12 },
  { key: 'donorYear', header: 'Рік авто', width: 10 },
]

/**
 * Header comparison key: case, spaces, Unicode form and apostrophes as in
 * names; the required-mark «*» and a trailing remark in brackets dropped —
 * «Код двигуна * (для двигуна)» → «код двигуна», «Ціна, грн *» → «ціна, грн».
 */
export function headerKey(header: string): string {
  return nameKey(header.replace(/\*/g, ' ').replace(/\([^)]*\)\s*$/, ' '))
}

const COMMON_BY_KEY = new Map<string, CommonColumn>(
  COMMON_HEADERS.map((c) => [headerKey(c.header), c.key]),
)
// Short forms seen in client tables.
COMMON_BY_KEY.set('ціна', 'price')
COMMON_BY_KEY.set('гарантія', 'warranty')
COMMON_BY_KEY.set('крос-номери', 'cross')
COMMON_BY_KEY.set('папка', 'folder')

/** The common column a header names, or null (a category column). */
export function commonColumn(header: string): CommonColumn | null {
  return COMMON_BY_KEY.get(headerKey(header)) ?? null
}

/** Hidden sheet that marks the site template (and its version). */
export const TEMPLATE_META_SHEET = 'meta'
export const TEMPLATE_MARKER = 'dls-import-template'
export const TEMPLATE_VERSION = '1'

/** Sheets of v4 / v5 / the site template that never hold product rows. */
export const NON_DATA_SHEETS = new Set(['як заповнювати', 'моделі', 'приклад', 'lists', 'meta'])

/**
 * Column the result table adds (26.2b, ARCH §4.3). Never data: the reader skips
 * it, so a result table uploaded again parses as the client's own table.
 */
export const RESULT_HEADER = 'Результат імпорту'
export const isResultColumn = (header: string) => headerKey(header) === headerKey(RESULT_HEADER)

/**
 * Exported tables escape a text starting with `= + - @` with an apostrophe
 * (ARCH §9); the reader drops that apostrophe again.
 */
export const escapeCellText = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v)
export const unescapeCellText = (v: string) => v.replace(/^'(?=[=+\-@])/, '')
