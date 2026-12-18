import type { Block, Field } from 'payload'

/**
 * Page blocks (DEV_CONTEXT §3, PROJECT_CONTEXT §4–5). One block type per block
 * of the homepage and "Про компанію". Each has Ukrainian labels and hints for
 * the client; an empty block is simply not rendered (frontend). Auto-filled
 * blocks (new arrivals, pickups, SUVs) expose a limit and a manual-pin list.
 *
 * Stage 2 renders these as a skeleton only (BlockRenderer → placeholder). Real
 * layout lands in stage 3.
 */

// ------------------------------------------------------------------ helpers
const text = (name: string, label: string, localized = true): Field => ({
  name,
  type: 'text',
  localized,
  label,
})
const area = (name: string, label: string): Field => ({
  name,
  type: 'textarea',
  localized: true,
  label,
})
const eyebrow: Field = text('eyebrow', 'Напис зверху (eyebrow)')
// The first screen (HeroBlock) never shows its eyebrow — hidden there only
// (audit 18.12, owner 19.12: no field in the admin that the site ignores).
const heroEyebrow: Field = {
  name: 'eyebrow',
  type: 'text',
  localized: true,
  label: 'Напис зверху (eyebrow)',
  admin: { hidden: true },
}
const heading: Field = text('heading', 'Заголовок')

/**
 * «Скільки показувати» of the auto-filled blocks: the field's bounds and default.
 * The one source of the default — code that reads a block with an empty `limit`
 * (home vehicle tabs) uses `AUTO_FILL_LIMIT.default`, not its own number.
 */
export const AUTO_FILL_LIMIT = { min: 1, max: 40, default: 15 } as const

const autoFillFields = (
  relationTo: 'products',
  pinnedHint = 'Решта — автоматично, найновіші в наявності.',
  hidePinned = false,
): Field[] => [
  heading,
  {
    name: 'limit',
    type: 'number',
    defaultValue: AUTO_FILL_LIMIT.default,
    min: AUTO_FILL_LIMIT.min,
    max: AUTO_FILL_LIMIT.max,
    label: 'Скільки показувати',
  },
  {
    name: 'pinned',
    type: 'relationship',
    relationTo,
    hasMany: true,
    label: 'Закріпити вручну',
    admin: { description: pinnedHint, hidden: hidePinned },
  },
]

// ------------------------------------------------------------------ blocks
export const heroBlock: Block = {
  slug: 'hero',
  labels: { singular: 'Перший екран', plural: 'Перші екрани' },
  fields: [
    {
      name: 'variant',
      type: 'select',
      defaultValue: 'a',
      label: 'Варіант',
      options: [
        { label: 'A', value: 'a' },
        { label: 'B', value: 'b' },
      ],
      // HeroBlock renders only B (A was never built); the default stays — a
      // default change would touch the schema.
      admin: { description: 'На сайті є лише варіант B. З варіантом A блок не показується.' },
    },
    heroEyebrow,
    heading,
    area('subheading', 'Підзаголовок'),
    { name: 'background', type: 'upload', relationTo: 'media', label: 'Фонове фото' },
    {
      name: 'mobileBackground',
      type: 'upload',
      relationTo: 'media',
      label: 'Фото для мобільного (вертикальне)',
      admin: {
        description:
          'Необовʼязково. На телефонах (ширина до 768 px) показується замість фонового фото. Порожнє — фонове фото на всіх ширинах.',
      },
    },
    {
      name: 'tiles',
      type: 'array',
      label: 'Плитки довіри (варіант B)',
      labels: { singular: 'Плитка', plural: 'Плитки' },
      maxRows: 4,
      admin: { description: 'Чотири плитки під текстом першого екрана. Лише для варіанта B.' },
      fields: [
        text('value', 'Значення (напр. «1 200+»)'),
        text('caption', 'Підпис (напр. «деталей»)'),
        {
          name: 'icon',
          type: 'select',
          label: 'Іконка',
          defaultValue: 'tread',
          options: [
            { label: 'Протектор', value: 'tread' },
            { label: 'Ключ', value: 'wrench' },
            { label: 'Зірка', value: 'star' },
            { label: 'Спідометр', value: 'speed' },
          ],
        },
      ],
    },
  ],
}

export const statsBlock: Block = {
  slug: 'stats',
  labels: { singular: 'DLSAuto в цифрах', plural: 'DLSAuto в цифрах' },
  fields: [
    heading,
    {
      name: 'items',
      type: 'array',
      label: 'Картки',
      labels: { singular: 'Картка', plural: 'Картки' },
      maxRows: 4,
      fields: [
        eyebrow,
        text('value', 'Значення (напр. «5 000+»)', false),
        area('text', 'Текст'),
        { name: 'accent', type: 'checkbox', defaultValue: false, label: 'Червона картка' },
      ],
    },
  ],
}

export const categoriesBlock: Block = {
  slug: 'categoriesBlock',
  labels: { singular: 'Категорії запчастин', plural: 'Категорії запчастин' },
  fields: [
    heading,
    {
      name: 'variant',
      type: 'select',
      defaultValue: 'a',
      label: 'Варіант',
      options: [
        { label: 'A — чисті картки', value: 'a' },
        { label: 'B — великі фото деталей без фону', value: 'b' },
      ],
      // CategoriesBentoBlock always renders A (audit 18.12).
      admin: { hidden: true },
    },
    {
      name: 'categories',
      type: 'relationship',
      relationTo: 'categories',
      hasMany: true,
      label: 'Категорії',
      admin: { description: 'Порожньо — усі опубліковані за порядком.' },
    },
    {
      name: 'searchChips',
      type: 'array',
      label: 'Кнопки «Часто шукають» (темна панель)',
      labels: { singular: 'Кнопка', plural: 'Кнопки' },
      admin: { description: 'Популярні запити в темній панелі «Усі категорії».' },
      fields: [text('label', 'Запит')],
    },
  ],
}

// STAGE_SERVICE_DIALOGS (owner 07.12): values = the service-dialog variants
// (src/lib/service-dialog.ts). Set — the banner / card arrow opens that dialog,
// its `link` is ignored. Shared by `hotOffers` items and `whatElseWeDo` cards.
const openDialogField = (what: string): Field => ({
  name: 'openDialog',
  type: 'select',
  label: 'Відкривати вікно заявки',
  options: [
    { label: 'СТО', value: 'sto' },
    { label: 'Ремонт паливної апаратури', value: 'fuel' },
    { label: 'Викуп авто', value: 'buyout' },
    { label: 'Пригін авто', value: 'car-order' },
  ],
  admin: {
    description: `Необовʼязково. Вибрано — клік по ${what} відкриває вікно заявки, посилання не діє.`,
  },
})

export const hotOffersBlock: Block = {
  slug: 'hotOffers',
  labels: { singular: 'Гарячі пропозиції', plural: 'Гарячі пропозиції' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      localized: true,
      label: 'Заголовок',
      admin: { description: 'За замовчуванням «Гарячі пропозиції».' },
    },
    {
      name: 'items',
      type: 'array',
      label: 'Банери',
      labels: { singular: 'Банер', plural: 'Банери' },
      admin: {
        description:
          'Зображення 1040×480 (кути скруглює сайт). Посилання — необовʼязкове. Поки без зображення — картка-заглушка з назвою та підписом.',
      },
      fields: [
        { name: 'image', type: 'upload', relationTo: 'media', label: 'Зображення (1040×480)' },
        text('title', 'Назва'),
        text('subtitle', 'Підпис'),
        { name: 'link', type: 'text', label: 'Посилання (необовʼязково)' },
        openDialogField('банеру'),
      ],
    },
  ],
}

export const modelsPickerBlock: Block = {
  slug: 'modelsPicker',
  labels: { singular: 'Деталі для вашого авто', plural: 'Деталі для вашого авто' },
  fields: [
    heading,
    {
      name: 'defaultBrand',
      type: 'relationship',
      relationTo: 'brands',
      label: 'Марка за замовчуванням',
    },
  ],
}

export const newArrivalsBlock: Block = {
  slug: 'newArrivals',
  labels: { singular: 'Нові надходження', plural: 'Нові надходження' },
  // `pinned` is not read here: new arrivals are pinned by the product's own
  // «Закріпити як новинку» (NewArrivalsBlock, audit 18.12) — hidden.
  fields: autoFillFields('products', undefined, true),
}

export const servicesBlock: Block = {
  slug: 'services',
  labels: { singular: 'Послуги', plural: 'Послуги' },
  fields: [
    heading,
    {
      name: 'items',
      type: 'array',
      label: 'Послуги',
      labels: { singular: 'Послуга', plural: 'Послуги' },
      fields: [
        text('title', 'Назва'),
        area('text', 'Опис'),
        { name: 'image', type: 'upload', relationTo: 'media', label: 'Фото' },
        text('link', 'Посилання', false),
      ],
    },
  ],
}

// «Запчастини на пікапи / позашляховики» pin rule (owner 07.12, DEV_CONTEXT §5).
const VEHICLE_PIN_HINT =
  'Кожен товар — першим у вкладці своєї моделі, у порядку списку; решта — автоматично. ' +
  'Проданий, заброньований чи прихований пропускається (зі списку не зникає). ' +
  'Товар моделі іншого типу кузова не показується.'

export const pickupsPartsBlock: Block = {
  slug: 'pickupsParts',
  labels: { singular: 'Запчастини на пікапи', plural: 'Запчастини на пікапи' },
  fields: [
    ...autoFillFields('products', VEHICLE_PIN_HINT),
    area('subheading', 'Підзаголовок (банер)'),
    { name: 'video', type: 'upload', relationTo: 'media', label: 'Відео банера' },
  ],
}

export const suvsPartsBlock: Block = {
  slug: 'suvsParts',
  labels: { singular: 'Запчастини на позашляховики', plural: 'Запчастини на позашляховики' },
  fields: [
    ...autoFillFields('products', VEHICLE_PIN_HINT),
    area('subheading', 'Підзаголовок (банер)'),
    { name: 'video', type: 'upload', relationTo: 'media', label: 'Відео банера' },
  ],
}

export const videoCheckBlock: Block = {
  slug: 'videoCheck',
  labels: { singular: 'Перевіряємо перед продажем', plural: 'Перевіряємо перед продажем' },
  fields: [
    heading,
    area('text', 'Підзаголовок'),
    {
      name: 'videos',
      type: 'array',
      label: 'Відео',
      labels: { singular: 'Відео', plural: 'Відео' },
      maxRows: 12,
      fields: [
        { name: 'video', type: 'upload', relationTo: 'media', label: 'Відео (mp4)' },
        text('badge', 'Бейдж (категорія)'),
        text('duration', 'Тривалість (напр. 0:58)', false),
      ],
    },
  ],
}

export const faqBlock: Block = {
  slug: 'faq',
  labels: { singular: 'Часті питання', plural: 'Часті питання' },
  fields: [
    heading,
    area('subheading', 'Підзаголовок'),
    {
      name: 'items',
      type: 'array',
      label: 'Питання',
      labels: { singular: 'Питання', plural: 'Питання' },
      fields: [text('question', 'Питання'), area('answer', 'Відповідь')],
    },
  ],
}

export const reviewsBlock: Block = {
  slug: 'reviewsBlock',
  labels: { singular: 'Відгуки', plural: 'Відгуки' },
  fields: [
    heading,
    {
      name: 'limit',
      type: 'number',
      defaultValue: 8,
      min: 1,
      max: 24,
      label: 'Скільки показувати',
    },
  ],
}

export const benefitsBlock: Block = {
  slug: 'benefits',
  labels: { singular: 'Переваги (над футером)', plural: 'Переваги' },
  fields: [
    {
      name: 'items',
      type: 'array',
      label: 'Картки',
      labels: { singular: 'Картка', plural: 'Картки' },
      maxRows: 3,
      fields: [
        text('label', 'Напис зверху (напр. «Відправка»)'),
        text('badge', 'Позначка (напр. «замовлення до 15:00»)'),
        {
          name: 'shipDay',
          type: 'checkbox',
          defaultValue: false,
          label: 'Велике значення — день відправки (сайт рахує сам)',
        },
        text('value', 'Велике значення (якщо не день відправки)'),
        {
          name: 'icon',
          type: 'select',
          label: 'Іконка плашки',
          defaultValue: 'tread',
          options: [
            { label: 'Протектор', value: 'tread' },
            { label: 'Картка', value: 'card' },
            { label: 'Ключ', value: 'wrench' },
          ],
        },
        text('note', 'Примітка (темна плашка)'),
        text('tag', 'Тег (зелений)'),
        {
          name: 'pairs',
          type: 'array',
          label: 'Рядки «назва — значення»',
          labels: { singular: 'Рядок', plural: 'Рядки' },
          fields: [text('k', 'Назва'), text('v', 'Значення')],
        },
      ],
    },
  ],
}

export const whatElseWeDoBlock: Block = {
  slug: 'whatElseWeDo',
  labels: { singular: 'Що ще ми робимо', plural: 'Що ще ми робимо' },
  fields: [
    heading,
    area('text', 'Текст справа'),
    { name: 'wideImage', type: 'upload', relationTo: 'media', label: 'Широке фото (зверху)' },
    {
      name: 'cards',
      type: 'array',
      label: 'Картки-послуги',
      labels: { singular: 'Картка-послуга', plural: 'Картки-послуги' },
      maxRows: 2,
      fields: [
        text('title', 'Назва'),
        area('text', 'Опис'),
        { name: 'image', type: 'upload', relationTo: 'media', label: 'Фото' },
        text('link', 'Посилання', false),
        openDialogField('стрілці картки'),
      ],
    },
  ],
}

// «DLSAuto у Telegram» (STAGE_TELEGRAM_BLOCK, owner 10.12): defaults are the
// export's texts, so a block added in the admin is filled at once. They are
// written for uk only — ru stays empty and falls back to uk, so a later uk edit
// is not shadowed by a stale ru copy. The channel link is `settings.messengers.
// telegram`, not a block field; no link → the block is not rendered.
const TELEGRAM_DEFAULTS = {
  heading: 'DLSAuto у\u00a0Telegram',
  text: 'Реальні ремонти, авто на розбір, запчастини в наявності та викуп автомобілів. Усе про нашу роботу в одному каналі.',
  buttonLabel: 'Підписатися на Telegram',
  items: [
    { icon: 'service', title: 'Автосервіс', text: 'Ремонти, діагностика та наші роботи' },
    {
      icon: 'parts',
      title: 'Авторозбірка',
      text: 'Запчастини, нові надходження та авто на розбір',
    },
    { icon: 'buyout', title: 'Автовикуп', text: 'Викуп автомобілів та актуальні пропозиції' },
  ],
} as const
const ukDefault =
  <T>(value: T) =>
  ({ locale }: { locale?: string }) =>
    locale === 'ru' ? undefined : value

export const telegramBlock: Block = {
  slug: 'telegram',
  labels: { singular: 'DLSAuto у Telegram', plural: 'DLSAuto у Telegram' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      localized: true,
      label: 'Заголовок',
      defaultValue: ukDefault(TELEGRAM_DEFAULTS.heading),
      admin: {
        description:
          'Посилання на канал — «Налаштування» → «Контакти» → «Месенджери» → Telegram. Порожнє або «#» — блок не показується.',
      },
    },
    {
      name: 'text',
      type: 'textarea',
      localized: true,
      label: 'Текст',
      defaultValue: ukDefault(TELEGRAM_DEFAULTS.text),
    },
    {
      name: 'buttonLabel',
      type: 'text',
      localized: true,
      label: 'Напис на кнопці',
      defaultValue: ukDefault(TELEGRAM_DEFAULTS.buttonLabel),
    },
    {
      name: 'items',
      type: 'array',
      label: 'Напрями',
      labels: { singular: 'Напрям', plural: 'Напрями' },
      maxRows: 3,
      defaultValue: ({ locale }: { locale?: string }) =>
        TELEGRAM_DEFAULTS.items.map((i) =>
          locale === 'ru' ? { icon: i.icon } : { icon: i.icon, title: i.title, text: i.text },
        ),
      fields: [
        {
          name: 'icon',
          type: 'select',
          label: 'Іконка',
          defaultValue: 'service',
          options: [
            { label: 'Ключ (автосервіс)', value: 'service' },
            { label: 'Шестерня (авторозбірка)', value: 'parts' },
            { label: 'Авто (автовикуп)', value: 'buyout' },
          ],
        },
        text('title', 'Назва'),
        area('text', 'Опис'),
      ],
    },
  ],
}

export const aboutHeroBlock: Block = {
  slug: 'aboutHero',
  labels: { singular: 'Перший екран «Про компанію»', plural: 'Перші екрани «Про компанію»' },
  fields: [eyebrow, heading, area('text', 'Текст')],
}

export const partPathBlock: Block = {
  slug: 'partPath',
  labels: { singular: 'Шлях деталі', plural: 'Шлях деталі' },
  fields: [
    heading,
    {
      name: 'steps',
      type: 'array',
      label: 'Кроки',
      labels: { singular: 'Крок', plural: 'Кроки' },
      fields: [
        text('title', 'Заголовок'),
        area('text', 'Текст'),
        // The scene is drawn in code (PartPath) — the photo is never shown.
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
          label: 'Фото',
          admin: { hidden: true },
        },
      ],
    },
  ],
}

export const teamBlock: Block = {
  slug: 'team',
  labels: { singular: 'Хто розбирає ваше авто', plural: 'Хто розбирає ваше авто' },
  fields: [
    heading,
    { name: 'lead', type: 'upload', relationTo: 'media', label: 'Широке фото (цех)' },
    text('leadCaption', 'Підпис на широкому фото'),
    {
      name: 'members',
      type: 'array',
      label: 'Люди',
      labels: { singular: 'Людина', plural: 'Люди' },
      fields: [
        { name: 'photo', type: 'upload', relationTo: 'media', label: 'Фото' },
        text('name', "Ім'я"),
        text('role', 'Роль'),
      ],
    },
  ],
}

export const ctaTextBlock: Block = {
  slug: 'ctaText',
  labels: { singular: 'Текстовий заклик', plural: 'Текстові заклики' },
  fields: [
    heading,
    area('text', 'Текст'),
    text('address', 'Адреса / графік (необовʼязково)'),
    text('buttonLabel', 'Напис на кнопці'),
    text('buttonLink', 'Посилання кнопки', false),
    text('linkLabel', 'Напис текстового посилання (необовʼязково)'),
    text('linkHref', 'Адреса текстового посилання', false),
  ],
}

export const richTextBlock: Block = {
  slug: 'richText',
  labels: { singular: 'Текстовий блок', plural: 'Текстові блоки' },
  fields: [{ name: 'content', type: 'richText', localized: true, label: 'Вміст' }],
}

export const contactsBlock: Block = {
  slug: 'contactsBlock',
  labels: { singular: 'Контакти', plural: 'Контакти' },
  fields: [
    heading,
    area('intro', 'Вступний текст'),
    {
      name: 'showForm',
      type: 'checkbox',
      defaultValue: true,
      label: 'Показувати форму «Запитати про деталь»',
    },
  ],
}

/** All block types available to the pages layout builder. */
export const pageBlocks: Block[] = [
  heroBlock,
  statsBlock,
  categoriesBlock,
  modelsPickerBlock,
  hotOffersBlock,
  newArrivalsBlock,
  servicesBlock,
  pickupsPartsBlock,
  suvsPartsBlock,
  videoCheckBlock,
  faqBlock,
  reviewsBlock,
  benefitsBlock,
  whatElseWeDoBlock,
  telegramBlock,
  aboutHeroBlock,
  partPathBlock,
  teamBlock,
  ctaTextBlock,
  richTextBlock,
  contactsBlock,
]

/**
 * Block types the site renders — the keys of `REGISTRY` in
 * `src/components/blocks/BlockRenderer.tsx` (its type requires exactly these).
 * `services`, `contactsBlock` and `richText` have no component: «Послуги» and
 * «Контакти» render nothing, a text block renders only as the whole layout of a
 * legal page (`[...slug]/page.tsx` → `legalContent`). Audit 18.12, owner 19.12.
 */
export const SITE_BLOCK_SLUGS = [
  'hero',
  'modelsPicker',
  'hotOffers',
  'categoriesBlock',
  'newArrivals',
  'pickupsParts',
  'suvsParts',
  'videoCheck',
  'benefits',
  'aboutHero',
  'stats',
  'partPath',
  'team',
  'whatElseWeDo',
  'telegram',
  'reviewsBlock',
  'ctaText',
  'faq',
] as const
export type SiteBlockSlug = (typeof SITE_BLOCK_SLUGS)[number]

/**
 * «Додати Блок» offers only blocks the site renders (Payload `filterOptions` on
 * the blocks field — admin-only, the schema keeps every block). A block type
 * already in the layout stays allowed: Payload rejects a save that holds a
 * filtered-out block, and legal pages (one text block) and the seeded «Контакти»
 * page must keep saving.
 */
export const pageBlocksFilter = ({ siblingData }: { siblingData?: unknown }): string[] => {
  const layout = (siblingData as { layout?: unknown } | undefined)?.layout
  const present = Array.isArray(layout)
    ? layout
        .map((b) => (b as { blockType?: unknown } | null)?.blockType)
        .filter((t): t is string => typeof t === 'string')
    : []
  return [...new Set<string>([...SITE_BLOCK_SLUGS, ...present])]
}
