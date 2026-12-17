import type { XlsxValue } from '@/lib/xlsx/write'

/**
 * KeyCRM catalog import file (STAGE_FEEDS_1, FEEDS_MAPPING §2.1). Columns in the
 * order of KeyCRM's own example (`docs/integrations/keycrm/key-crm-example.xlsx`);
 * «Товари: ID» is deliberately absent — the products do not exist in KeyCRM yet
 * (help: do not give that column for new products). Update key = «Артикул» = sku.
 * No variants, properties, weights or barcodes: we have no such data.
 */
export const KEYCRM_CATALOG_HEADERS = [
  'Назва',
  'Опис',
  'Валюта',
  'Одиниці виміру',
  'Категорія',
  'Зображення товару',
  'Вага',
  'Довжина',
  'Висота',
  'Ширина',
  'Артикул',
  'Штрих-код',
  'Вартість',
  'Закупівельна вартість',
  'Зображення варіанта',
  'Вага варіанту',
  'Довжина варіанту',
  'Висота варіанту',
  'Ширина варіанту',
  'Властивість 1',
  'Значення властивості 1',
  'Властивість 2',
  'Значення властивості 2',
] as const

export const KEYCRM_CURRENCY = 'UAH'
export const KEYCRM_UNIT = 'шт'

export type KeycrmCatalogItem = {
  sku: string
  /** Name, uk. */
  name: string
  /** Auto description, uk, plain text. */
  description: string
  category: string
  partType: string
  /** Absolute photo URLs, main first. */
  photoUrls: string[]
  price: number
}

/** «Категорія;Тип» — two levels in KeyCRM (owner 03.12). `;` is the level separator. */
export function keycrmCategory(category: string, partType: string): string {
  const clean = (s: string) => s.replace(/;/g, ',').trim()
  return [clean(category), clean(partType)].filter(Boolean).join(';')
}

/**
 * «Назва» in the KeyCRM file: name + « — » + sku, on every row (17.12). KeyCRM
 * treats rows with one name as variants of one product and keeps one card:
 * the site has products with equal names (B2500-0005 was lost to FR98-0117).
 * Only the file — names on the site, Prom and the feeds stay as they are.
 */
export function keycrmCatalogName(item: Pick<KeycrmCatalogItem, 'name' | 'sku'>): string {
  return `${item.name.trim()} — ${item.sku}`
}

/** One row in {@link KEYCRM_CATALOG_HEADERS} order. */
export function keycrmCatalogRow(item: KeycrmCatalogItem): XlsxValue[] {
  const byHeader: Partial<Record<(typeof KEYCRM_CATALOG_HEADERS)[number], XlsxValue>> = {
    Назва: keycrmCatalogName(item),
    Опис: item.description,
    Валюта: KEYCRM_CURRENCY,
    'Одиниці виміру': KEYCRM_UNIT,
    Категорія: keycrmCategory(item.category, item.partType),
    // Several images in one column, comma-separated (KeyCRM help).
    'Зображення товару': item.photoUrls.join(','),
    Артикул: item.sku,
    Вартість: item.price,
  }
  return KEYCRM_CATALOG_HEADERS.map((h) => byHeader[h] ?? null)
}

/** Equal «Назва» in one KeyCRM file — KeyCRM would merge the rows into one card. */
export class KeycrmCatalogNameError extends Error {
  constructor(readonly duplicates: string[]) {
    super(
      `У файлі KeyCRM повторюються назви (${duplicates.length}): ${duplicates.slice(0, 5).join('; ')}` +
        (duplicates.length > 5 ? '…' : '.'),
    )
    this.name = 'KeycrmCatalogNameError'
  }
}

/** Names met more than once (KeyCRM compares them as given — exact match). */
export function duplicateKeycrmNames(names: string[]): string[] {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const n of names) (seen.has(n) ? dup : seen).add(n)
  return [...dup]
}

/**
 * Header row + item rows. Throws {@link KeycrmCatalogNameError} when two rows
 * carry one «Назва»: such a file would lose cards silently, better none.
 */
export function keycrmCatalogRows(items: KeycrmCatalogItem[]): XlsxValue[][] {
  const dup = duplicateKeycrmNames(items.map(keycrmCatalogName))
  if (dup.length) throw new KeycrmCatalogNameError(dup)
  return [[...KEYCRM_CATALOG_HEADERS], ...items.map(keycrmCatalogRow)]
}
