/**
 * Vacancies seed data (STAGE_VACANCIES) — the one source for `pnpm db:seed` and
 * `pnpm seed:vacancies`. Draft texts 1:1 from the export (docs/design-export:
 * DLSAuto-Вакансії / DLSAuto-Вакансія, DLSAuto-Вакансії.README.md «Дані
 * вакансій»). «Менеджер з продажу» has no description in the export — none here
 * either. uk only; ru falls back to uk until translated in the admin.
 *
 * `seedVacanciesIfEmpty` is the stage/prod path (owner 09.12): it fills only what
 * is empty — any vacancy record → vacancies untouched; any filled field of the
 * page global → global untouched — and looks photos up in the media library by
 * filename, never uploads them (not found → field left empty, reported).
 */

const lines = (items: string[]) => items.join('\n')

/** Page photos: export path (db:seed uploads from it) — the basename is the media filename. */
export const VACANCIES_PAGE_PHOTOS = {
  heroImage: { file: 'assets/contacts-gate.jpg', alt: 'Брама DLSAuto в Запоріжжі' },
  whyImage: { file: 'assets/about-ceh.jpg', alt: 'Робочий момент у цеху DLSAuto' },
} as const

export type VacanciesPagePhoto = keyof typeof VACANCIES_PAGE_PHOTOS

export const VACANCIES_PAGE_TEXT = {
  heading: 'Робота в DLSAuto',
  intro:
    'Шукаємо людей, які знаються на авто або хочуть цьому навчитися. Працюємо в Запоріжжі, розбираємо пікапи та позашляховики, маємо власне СТО.',
  whyHeading: 'Чому з нами працюють',
  reasons: [
    { title: 'Стабільна оплата', text: 'Зарплата вчасно, без затримок.' },
    { title: 'Навчаємо', text: 'Покажемо, як працювати з нашими авто та запчастинами.' },
    {
      title: 'Свій напрям',
      text: 'Пікапи та позашляховики: вузька спеціалізація, зрозумілі задачі.',
    },
    { title: 'Усе на одному майданчику', text: 'Розбірка, склад і СТО поруч.' },
    { title: 'Команда', text: 'Невеликий колектив, де всі одне одного знають.' },
  ],
  listHeading: 'Відкриті вакансії',
  emptyText:
    'Зараз відкритих вакансій немає. Залиште контакти — ми зателефонуємо, коли з’являться.',
}

/** The global's content fields — what «filled» is checked on. */
export const VACANCIES_PAGE_FIELDS = [
  'heading',
  'intro',
  'heroImage',
  'whyHeading',
  'whyImage',
  'reasons',
  'listHeading',
  'emptyText',
] as const

/** In this order → `_order` follows it (orderable collection). */
export const VACANCIES = [
  {
    slug: 'menedzher-z-prodazhu',
    title: 'Менеджер з продажу',
    direction: 'Продажі',
    experience: 'від 1 року',
    salary: 'за домовленістю',
    sections: [] as { title: string; items: string }[],
  },
  {
    slug: 'avtorozbirnyk',
    title: 'Авторозбірник',
    direction: 'Розбірка',
    experience: 'бажано',
    salary: 'за домовленістю',
    sections: [
      {
        title: 'Що потрібно робити',
        items: lines([
          'розбирати автомобілі: пікапи та позашляховики;',
          'знімати вузли й деталі без пошкоджень;',
          'перевіряти стан деталі, маркувати та передавати на склад;',
          'підтримувати порядок на робочому місці та в інструменті.',
        ]),
      },
      {
        title: 'Кого шукаємо',
        items: lines([
          'досвід розбирання або ремонту авто буде перевагою, без досвіду — навчимо;',
          'знання будови автомобіля;',
          'акуратність і фізична витривалість.',
        ]),
      },
      {
        title: 'Що пропонуємо',
        items: lines([
          'оплата за домовленістю, вчасно;',
          'інструмент і спецодяг;',
          'навчання на місці.',
        ]),
      },
    ],
  },
  {
    slug: 'avtoslyusar',
    title: 'Автослюсар',
    direction: 'СТО',
    experience: 'від 1 року',
    // Client 14.12: a share of the work done, not a fixed rate.
    salary: 'Відсоток від виконаних робіт',
    sections: [
      {
        title: 'Що потрібно робити',
        items: lines([
          'діагностувати та ремонтувати ходову, двигун, трансмісію;',
          'встановлювати запчастини на авто клієнтів;',
          'перевіряти вузли перед продажем;',
          'узгоджувати обсяг робіт із майстром.',
        ]),
      },
      {
        title: 'Кого шукаємо',
        items: lines([
          'досвід роботи автослюсарем від 1 року;',
          'уміння працювати з діагностичним обладнанням;',
          'досвід із пікапами та позашляховиками буде перевагою.',
        ]),
      },
      {
        title: 'Що пропонуємо',
        items: lines([
          'оплата — відсоток від виконаних робіт, вчасно;',
          'обладнаний бокс та інструмент;',
          'постійний потік робіт.',
        ]),
      },
    ],
  },
].map((v) => ({
  ...v,
  format: lines(['На місці', 'Повний день']),
  published: true,
}))

/** Media filename of a page photo (as db:seed stores it: the export basename). */
export function photoFilename(key: VacanciesPagePhoto): string {
  const file = VACANCIES_PAGE_PHOTOS[key].file
  return file.slice(file.lastIndexOf('/') + 1)
}

/** True if the value carries content: text, a number/id, a non-empty array or object. */
function hasContent(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === 'string') return value.trim() !== ''
  if (typeof value === 'number' || typeof value === 'boolean') return true
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'object') return Object.values(value).some(hasContent)
  return false
}

/**
 * True if any content field of the `vacanciesPage` global is filled, in any
 * locale (read with `locale: 'all'` → localized fields are `{ uk, ru }`).
 */
export function isVacanciesPageFilled(doc: Record<string, unknown> | null | undefined): boolean {
  if (!doc) return false
  return VACANCIES_PAGE_FIELDS.some((k) => hasContent(doc[k]))
}

export type SeedVacanciesDeps = {
  /** Number of `vacancies` records, published or not. */
  countVacancies(): Promise<number>
  createVacancy(data: (typeof VACANCIES)[number]): Promise<unknown>
  /** The global, all locales. */
  readPage(): Promise<Record<string, unknown> | null>
  /** Write the global (uk). */
  writePage(data: Record<string, unknown>): Promise<unknown>
  /** Media id by exact filename, or null. */
  findMedia(filename: string): Promise<number | null>
  log(msg: string): void
}

export type SeedVacanciesResult = {
  vacancies: 'created' | 'skipped'
  page: 'filled' | 'skipped'
  missingPhotos: string[]
}

export async function seedVacanciesIfEmpty(deps: SeedVacanciesDeps): Promise<SeedVacanciesResult> {
  const result: SeedVacanciesResult = { vacancies: 'skipped', page: 'skipped', missingPhotos: [] }

  const count = await deps.countVacancies()
  if (count > 0) {
    deps.log(`vacancies: skipped — the collection already has ${count} record(s)`)
  } else {
    for (const v of VACANCIES) await deps.createVacancy(v)
    result.vacancies = 'created'
    deps.log(`vacancies: created ${VACANCIES.length}`)
  }

  if (isVacanciesPageFilled(await deps.readPage())) {
    deps.log('page «Сторінка «Вакансії»»: skipped — the global already has filled fields')
    return result
  }
  const photos: Record<string, number | null> = {}
  for (const key of Object.keys(VACANCIES_PAGE_PHOTOS) as VacanciesPagePhoto[]) {
    const filename = photoFilename(key)
    const id = await deps.findMedia(filename)
    photos[key] = id
    if (id === null) {
      result.missingPhotos.push(filename)
      deps.log(`page photo ${key}: «${filename}» not found in the media library — left empty`)
    }
  }
  await deps.writePage({ ...VACANCIES_PAGE_TEXT, ...photos })
  result.page = 'filled'
  deps.log('page «Сторінка «Вакансії»»: filled')
  return result
}
