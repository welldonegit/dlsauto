import type { Payload } from 'payload'

import { indexToCol } from '@/lib/xlsx/sheet'
import { buildWorkbook, type CellValue, type SheetSpec, type Validation } from '@/lib/xlsx/workbook'

import {
  COMMON_HEADERS,
  TEMPLATE_MARKER,
  TEMPLATE_META_SHEET,
  TEMPLATE_VERSION,
  type CommonColumn,
} from './columns'

/**
 * «Завантажити шаблон» (batch 26, session 26.1): an .xlsx built from the live
 * dictionaries — one sheet per published category (common columns of v5 plus
 * «Папка з фото» and an optional «Артикул», then the category's characteristics),
 * drop-downs for model, condition, pickup point, original/analogue and select
 * characteristics, text format for «Артикул», «Папка з фото» and the number
 * columns OEM / cross (so «1» or «0986…» stay as typed). «Як заповнювати» — the
 * instruction with an archive example; «Моделі» — the model list; «Приклад» —
 * sample rows (never imported).
 */

export type TemplateSpec = {
  name: string
  unit: string | null
  type: 'text' | 'number' | 'select'
  required: boolean
  forTypes: string[]
  options: string[]
}

export type TemplateData = {
  categories: { name: string; specs: TemplateSpec[] }[]
  models: string[]
  conditions: string[]
  pickupPoints: string[]
  originals: string[]
}

/** «Mitsubishi L200 III (1996–2005)», «Peugeot Landtrek (2020–…)», «Isuzu D-Max» — as v5. */
export function templateModelLabel(m: {
  brand: string
  name: string
  generation?: string | null
  yearFrom?: number | null
  yearTo?: number | null
}): string {
  const base = [m.brand, m.name, m.generation].filter(Boolean).join(' ')
  if (!m.yearFrom) return base
  return `${base} (${m.yearFrom}–${m.yearTo ?? '…'})`
}

/** Header of a characteristic column: «Об'єм, л *», «Код двигуна * (для: Двигун у зборі)». */
export function specHeader(s: TemplateSpec): string {
  let h = s.unit ? `${s.name}, ${s.unit}` : s.name
  if (s.required && s.forTypes.length) h += ` * (для: ${s.forTypes.join(', ')})`
  else if (s.required) h += ' *'
  return h
}

/** Condition labels — the products' «Стан» options (Products.conditionLabel). */
export const CONDITION_LABELS = ['Б/в, перевірений', 'Б/в', 'Б/в, з дефектами', 'Новий']
/** v5 writes these in lower case. */
export const ORIGINAL_LABELS = ['оригінал', 'аналог']

export async function loadTemplateData(payload: Payload): Promise<TemplateData> {
  const [cats, models, points] = await Promise.all([
    payload.find({
      collection: 'categories',
      where: { published: { equals: true } },
      sort: '_order',
      depth: 1,
      limit: 100,
      locale: 'uk',
      overrideAccess: true,
    }),
    payload.find({
      collection: 'models',
      where: { published: { equals: true } },
      sort: '_order',
      depth: 1,
      limit: 1000,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'pickup-points',
      depth: 0,
      limit: 100,
      locale: 'uk',
      overrideAccess: true,
    }),
  ])
  const pickup = [...points.docs].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
  return {
    categories: cats.docs.map((c) => ({
      name: c.name,
      specs: (c.specTemplate ?? []).map((s) => ({
        name: s.name,
        unit: s.unit ?? null,
        type: s.type,
        required: Boolean(s.required),
        forTypes: (s.requiredForTypes ?? [])
          .map((t) => (typeof t === 'object' && t ? t.name : ''))
          .filter(Boolean),
        options: (s.options ?? []).map((o) => o.value).filter(Boolean),
      })),
    })),
    models: models.docs.map((m) =>
      templateModelLabel({
        brand: typeof m.brand === 'object' && m.brand ? m.brand.name : '',
        name: m.name,
        generation: m.generation,
        yearFrom: m.yearFrom,
        yearTo: m.yearTo,
      }),
    ),
    conditions: CONDITION_LABELS,
    pickupPoints: pickup.map((p) => p.name),
    originals: ORIGINAL_LABELS,
  }
}

const DATA_ROWS = 1000
const TEXT_COLUMNS = new Set<CommonColumn>(['sku', 'folder', 'oem', 'cross'])

const INSTRUCTION: string[] = [
  'Один рядок = одна деталь. Вносьте деталь на аркуш її категорії. Приклад — на аркуші «Приклад».',
  "Колонки з * — обов'язкові, решта — якщо знаєте. Якщо біля зірочки є уточнення («для: …») — обов'язково тільки для таких деталей.",
  '',
  'Артикул — для нової деталі залиште порожнім: сайт поставить артикул сам. Артикул пишіть, тільки щоб оновити товар, який уже є на сайті (тоді заповнюйте лише ті колонки, що змінюються; порожня клітинка нічого не стирає).',
  'Папка з фото — коротка назва папки з фото цієї деталі в архіві: «1», «2», «бампер-ranger». У кожної деталі своя папка, назви в таблиці не повторюються.',
  "Назва — як ви пишете на Prom, тільки без марки й моделі. Обов'язково сторона: «Фара ліва», «Двері задні праві», «Важіль передній верхній лівий». Якщо продаєте парою — «Фари, пара».",
  'Авто — виберіть зі списку. Немає потрібної моделі — просто впишіть вручну: марка, модель, роки. Ми додамо її в список.',
  'Ціна — число в гривнях. Стан — зі списку («Б/в, перевірений» — якщо перевіряли на авто чи стенді).',
  'Опис — своїми словами: що перевірено, які дефекти, що входить у комплект.',
  'Гарантія — скільки днів, 0 — без гарантії.',
  'OEM-номер — якщо є на деталі. Крос-номери / замінники — інші номери цієї ж деталі, через крапку з комою.',
  'Також підходить на — усі інші авто, на які стає деталь, через крапку з комою (скільки завгодно). Назви — як на аркуші «Моделі»; немає в списку — впишіть вручну.',
  'Кількість — порожньо = 1. Де лежить — порожньо = основний пункт. Оригінал / аналог — порожньо = оригінал.',
  '№ авто — ваша позначка машини, з якої знята деталь (номер або «Ranger синій»); однакова для всіх деталей з цієї машини. Рік авто — рік цієї машини. Якщо не знаєте — залиште порожнім.',
  "Колонки праворуч (об'єм, паливо, діаметр тощо) — свої для кожної категорії, заповнюйте, що знаєте.",
  '',
  'ФОТО. Зберіть фото в архів ZIP (можна кілька архівів). Одна деталь — одна папка; назва папки = значення «Папка з фото» в таблиці (великі й малі літери не важливі).',
  'Фото всередині не перейменовуйте — імена можуть бути будь-які, як з телефона. Головне фото — перше за порядком імен: 1, 2, 10 (не 1, 10, 2).',
  "Фото дефектів — у підпапку «дефекти» всередині папки деталі (необов'язково).",
  'Формати фото — JPEG, PNG або WebP. Фото HEIC з iPhone не приймаються: на iPhone увімкніть «Параметри → Камера → Формати → Найсумісніший», з Mac — «Експорт» у JPEG.',
  'Приклад архіву:',
  'Фото.zip',
  '   1/                 ← «Папка з фото» = 1',
  '      IMG_0001.jpg    ← головне фото',
  '      IMG_0002.jpg',
  '      дефекти/',
  '         IMG_0005.jpg',
  '   бампер-ranger/     ← «Папка з фото» = бампер-ranger',
  '      1.jpg',
  '      2.jpg',
  '      10.jpg',
]

const EXAMPLE_HEADER = [
  'Артикул',
  'Папка з фото',
  'Назва *',
  'Авто *',
  'Ціна, грн *',
  'Стан *',
  'Опис *',
  'Гарантія, днів *',
  'OEM-номер',
  'Крос-номери / замінники',
  'Також підходить на',
  'Кількість',
  'Де лежить',
  'Оригінал / аналог',
  '№ авто',
  'Рік авто',
  'Колонки категорії',
]

// The sample rows of v5 «Приклад» (docs/products/DLSAuto_tovary_shablon_v5.xlsx),
// with a folder instead of the pre-filled article code.
const EXAMPLE_ROWS: CellValue[][] = [
  [
    '',
    '1',
    'Двері передні ліві',
    'Nissan Navara D40 (2005–2015)',
    6500,
    'Б/в, перевірений',
    "Без вм'ятин, дрібна подряпина на ручці (є на фото). Зі склом і склопідйомником.",
    14,
    '80101EB330',
    '',
    'Nissan Pathfinder R51 (2005–2015)',
    '',
    '',
    'оригінал',
    '17',
    2009,
    'Колір: сірий',
  ],
  [
    '',
    '2',
    'Двигун 2.5 dCi',
    'Nissan Navara D40 (2005–2015)',
    85000,
    'Б/в, перевірений',
    'Заведений на авто, компресія в нормі. З турбіною і ПНВТ.',
    14,
    '10102EC00A',
    '(інший номер 1); (інший номер 2)',
    'Nissan Pathfinder R51 (2005–2015)',
    '',
    '',
    'оригінал',
    '17',
    2009,
    "Код двигуна: YD25DDTi; Об'єм: 2.5; Паливо: дизель; Пробіг: 186000",
  ],
  [
    '',
    'фари-ranger',
    'Фари галоген, пара',
    'Ford Ranger (2006–2012)',
    8500,
    'Б/в, з дефектами',
    'Скла цілі, у правої зламане вушко кріплення (є на фото). Без ламп.',
    0,
    '',
    '',
    'Mazda BT-50 (2006–2012); Ford Ranger (1998–2006)',
    '',
    'Дніпро',
    'оригінал',
    '',
    '',
    'Тип лампи: галоген',
  ],
]

/** Build the template workbook from the dictionaries. */
export function buildImportTemplate(data: TemplateData, now = new Date()): Buffer {
  // Hidden «lists»: A models, B conditions, C pickup points, D original, E… select specs.
  const listCols: string[][] = [data.models, data.conditions, data.pickupPoints, data.originals]
  const specListCol = new Map<string, number>()
  for (const cat of data.categories) {
    for (const s of cat.specs) {
      if (s.type !== 'select' || s.options.length === 0) continue
      const key = s.options.join('\u0001')
      if (!specListCol.has(key)) {
        specListCol.set(key, listCols.length)
        listCols.push(s.options)
      }
    }
  }
  const listRef = (col: number, len: number) =>
    `lists!$${indexToCol(col)}$1:$${indexToCol(col)}$${Math.max(len, 1)}`
  const listRows: CellValue[][] = []
  const longest = Math.max(...listCols.map((c) => c.length))
  for (let r = 0; r < longest; r++) listRows.push(listCols.map((c) => c[r] ?? ''))

  const last = DATA_ROWS + 1
  const colOf = (key: CommonColumn) => indexToCol(COMMON_HEADERS.findIndex((c) => c.key === key))
  const range = (key: CommonColumn) => `${colOf(key)}2:${colOf(key)}${last}`
  const pick = 'Виберіть значення зі списку.'
  const commonValidations: Validation[] = [
    {
      type: 'list',
      sqref: range('model'),
      source: listRef(0, data.models.length),
      strict: false,
      error: 'Моделі немає в списку — її додадуть під час перевірки.',
    },
    {
      type: 'list',
      sqref: range('condition'),
      source: listRef(1, data.conditions.length),
      strict: true,
      error: pick,
    },
    {
      type: 'list',
      sqref: range('pickupPoint'),
      source: listRef(2, data.pickupPoints.length),
      strict: true,
      error: pick,
    },
    {
      type: 'list',
      sqref: range('original'),
      source: listRef(3, data.originals.length),
      strict: true,
      error: pick,
    },
    {
      type: 'decimal',
      sqref: range('price'),
      min: 1,
      max: 10_000_000,
      error: 'Ціна — число в гривнях.',
    },
    {
      type: 'whole',
      sqref: range('warranty'),
      min: 0,
      max: 3650,
      error: 'Гарантія — кількість днів, 0 — без гарантії.',
    },
    {
      type: 'whole',
      sqref: range('quantity'),
      min: 1,
      max: 100,
      error: 'Кількість — ціле число.',
    },
    {
      type: 'whole',
      sqref: range('donorYear'),
      min: 1980,
      max: 2030,
      error: 'Рік — чотири цифри, наприклад 2009.',
    },
  ]

  const categorySheets: SheetSpec[] = data.categories.map((cat) => {
    const headers = [...COMMON_HEADERS.map((c) => c.header), ...cat.specs.map(specHeader)]
    const validations = [...commonValidations]
    cat.specs.forEach((s, i) => {
      const col = specListCol.get(s.options.join('\u0001'))
      if (s.type !== 'select' || col == null) return
      const letter = indexToCol(COMMON_HEADERS.length + i)
      validations.push({
        type: 'list',
        sqref: `${letter}2:${letter}${last}`,
        source: listRef(col, s.options.length),
        strict: true,
        error: pick,
      })
    })
    return {
      name: sheetName(cat.name),
      header: true,
      rows: [headers],
      cols: [
        ...COMMON_HEADERS.map((c) => ({ width: c.width, text: TEXT_COLUMNS.has(c.key) })),
        ...cat.specs.map(() => ({ width: 24 })),
      ],
      validations,
    }
  })

  const generated = new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    dateStyle: 'short',
  }).format(now)

  return buildWorkbook([
    {
      name: 'Як заповнювати',
      rows: [...INSTRUCTION.map((t) => [t]), [''], [`Шаблон сформовано ${generated}.`]],
      cols: [{ width: 130, wrap: true }],
    },
    {
      name: 'Моделі',
      rows: [
        [
          'Список моделей для колонки «Авто». Немає потрібної — впишіть у таблиці вручну, ми додамо.',
        ],
        ...data.models.map((m) => [m]),
      ],
      cols: [{ width: 60 }],
    },
    {
      name: 'Приклад',
      header: true,
      rows: [EXAMPLE_HEADER, ...EXAMPLE_ROWS],
      cols: [
        ...COMMON_HEADERS.map((c) => ({ width: c.width, text: TEXT_COLUMNS.has(c.key) })),
        { width: 40 },
      ],
    },
    { name: 'lists', hidden: true, rows: listRows },
    {
      name: TEMPLATE_META_SHEET,
      hidden: true,
      rows: [[TEMPLATE_MARKER], [TEMPLATE_VERSION], [now.toISOString()]],
    },
    ...categorySheets,
  ])
}

/** Excel sheet names: ≤ 31 characters, none of []:*?/\. */
function sheetName(name: string): string {
  return (
    name
      .replace(/[[\]:*?/\\]/g, ' ')
      .slice(0, 31)
      .trim() || 'Аркуш'
  )
}
