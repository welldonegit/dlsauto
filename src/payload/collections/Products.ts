import type { CollectionConfig } from 'payload'

import { productAutoDescription } from '@/lib/auto-description'
import {
  availability,
  formatSku,
  mergePreviousSkus,
  nextSkuSeq,
  SKIP_PREVIOUS_SKU,
  normalizeOemList,
  KEYCRM_ISSUE_OPTIONS,
  REVIEW_REASON_OPTIONS,
  skuPrefixFor,
  VISIBLE_WHERE,
} from '@/lib/rules'
import { usedSkusBesidesCurrent } from '@/lib/product-import/issued'
import { POSITION_OPTIONS, type PositionRule } from '@/lib/rules/position'
import { receivedAtOnCreate } from '@/lib/rules/isNew'
import { LIFECYCLE_WRITE } from '@/lib/rules/lifecycle'
import { isPriceFromKeycrm } from '@/lib/prices/config'
import { promPriceAfterChange } from '@/lib/prices/prom-queue'
import { onSaleForWrite, validateOldPrice } from '@/lib/rules/discount'
import { RU_SYSTEM_WRITE } from '@/lib/ru/context'
import { detectManualRu, type StoredAllLocales } from '@/lib/ru/manual'

import { isAdminOrManager } from '../access'
import { seoFields, slugField } from '../fields'
import { GROUP } from '../groups'

/**
 * Products (DEV_CONTEXT §4, §5) — the core catalog item. Every part is unique:
 * availability is driven by `quantity` (from the KeyCRM stock webhook, Р19) and
 * `status`; on the transition to sold the `soldAt` timestamp is stamped (sold
 * pages live on, Р39). The `category` is derived from `partType` (Р7) and shown
 * read-only. OEM numbers are stored as entered plus a normalized copy
 * (`oemNormalized`) for search. Localized: name, description, conditionText,
 * completeness, specValues/specs, searchKeywords, seo*.
 */
const RU_MODE_OPTIONS = [
  { label: 'авто', value: 'auto' },
  { label: 'вручну', value: 'manual' },
]

export const Products: CollectionConfig = {
  slug: 'products',
  labels: { singular: 'Товар', plural: 'Товари' },
  orderable: true,
  access: {
    // Guests never see hidden products nor new ones not opened yet (batch 26,
    // ARCH §2.3); staff see everything.
    read: ({ req: { user } }) => (user ? true : { and: [...VISIBLE_WHERE] }),
    create: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdminOrManager,
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['sku', 'name', 'partType', 'model', 'price', 'status', 'needsReview'],
    group: GROUP.daily,
    listSearchableFields: ['sku', 'name', 'oemNormalized', 'crossNormalized'],
  },
  hooks: {
    beforeValidate: [
      async ({ data, req, operation }) => {
        if (!data) return data
        // Keep a normalized OEM copy in sync for search.
        const oem = Array.isArray(data.oem)
          ? (data.oem as { number?: string }[]).map((o) => o?.number ?? '').filter(Boolean)
          : []
        data.oemNormalized = normalizeOemList(oem)
        // Same for cross / replacement numbers (Р52) — normalized copy for search
        // and alternatives matching.
        const cross = Array.isArray(data.crossNumbers)
          ? (data.crossNumbers as { number?: string }[]).map((o) => o?.number ?? '').filter(Boolean)
          : []
        data.crossNormalized = normalizeOemList(cross)
        // Stamp soldAt on the first transition into "sold"; keep it afterwards.
        if (data.status === 'sold' && !data.soldAt) data.soldAt = new Date().toISOString()
        // Category is derived from the part type (Р7); position rule is enforced
        // against the type's positionRule.
        const typeRel = data.partType
        const typeId = typeof typeRel === 'object' && typeRel ? typeRel.id : typeRel
        if (typeId != null) {
          const pt = await req.payload.findByID({
            collection: 'part-types',
            id: typeId as number,
            depth: 0,
          })
          if (pt?.category != null) {
            data.category = typeof pt.category === 'object' ? pt.category.id : pt.category
          }
          const rule = pt?.positionRule as PositionRule | undefined
          const pos = data.position as string | undefined
          const sideRequired = rule === 'lr' || rule === 'fb' || rule === 'seat'
          // Review-queue items (Prom import) may lack a side on purpose — that is
          // exactly what a human resolves before publishing, so don't block them.
          if (sideRequired && !data.needsReview && (!pos || pos === 'none')) {
            throw new Error(
              `Для типу «${pt?.name ?? ''}» обовʼязкове розташування (правило ${rule}).`,
            )
          }
        }
        // Auto-article for a new product with no SKU (admin create). Prefix comes
        // from the model (`models.skuPrefix`); tyres/disks → TD, no model → UNI
        // (docs/products/SKU_PREFIXES.md). The field stays editable afterwards.
        if (operation === 'create' && !data.sku) {
          let categorySlug: string | null = null
          if (data.category != null) {
            const cat = await req.payload.findByID({
              collection: 'categories',
              id: data.category as number,
              depth: 0,
            })
            categorySlug = (cat?.slug as string) ?? null
          }
          let modelPrefix: string | null = null
          const modelRel = data.model
          const modelId = typeof modelRel === 'object' && modelRel ? modelRel.id : modelRel
          if (modelId != null) {
            const mdl = await req.payload.findByID({
              collection: 'models',
              id: modelId as number,
              depth: 0,
            })
            modelPrefix = (mdl?.skuPrefix as string) ?? null
          }
          const prefix = skuPrefixFor({ categorySlug, modelPrefix })
          const existing = await req.payload.find({
            collection: 'products',
            where: { sku: { like: `${prefix}-` } },
            limit: 10000,
            depth: 0,
            pagination: false,
          })
          const skus = existing.docs.map((d) => d.sku as string).filter(Boolean)
          // Articles once given to import rows (owner 14.12) or once held by a
          // product (`previousSkus`, owner 17.12) are never given again.
          const { issued, previous } = await usedSkusBesidesCurrent(req.payload, prefix)
          data.sku = formatSku(prefix, nextSkuSeq(prefix, skus, issued, previous))
        }
        return data
      },
    ],
    beforeChange: [
      ({ data, originalDoc, operation, context, req }) => {
        // Life cycle (batch 26, ARCH §2.2–§3). Created by a person (admin form,
        // staff REST) → a draft with «Опублікувати», hidden until KeyCRM like an
        // imported one (В3). The Prom import and the seed run without a user and
        // keep `legacy`; the import worker sets `draft` itself. On update the
        // form never changes it: a card opened before the worker opened the
        // product would put it back — only the site's own writes pass
        // `LIFECYCLE_WRITE` (publish, return to draft).
        if (!context?.[LIFECYCLE_WRITE]) {
          if (operation === 'create') {
            if (req.user) data.lifecycle = 'draft'
            else data.lifecycle ??= 'legacy'
            data.firstPublishedAt = null
            data.keycrmIssue = null
            data.keycrmIssueText = null
            data.keycrmIssueAt = null
          } else if (originalDoc) {
            data.lifecycle = originalDoc.lifecycle
            data.firstPublishedAt = originalDoc.firstPublishedAt ?? null
            data.keycrmIssue = originalDoc.keycrmIssue ?? null
            data.keycrmIssueText = originalDoc.keycrmIssueText ?? null
            data.keycrmIssueAt = originalDoc.keycrmIssueAt ?? null
          }
        }
        // «Дата надходження» = today on create (admin, client table); the Prom
        // import opts out via context (Р61). Drives «Нове» (DEV_CONTEXT §5).
        const received = receivedAtOnCreate({
          operation,
          receivedAt: data.receivedAt,
          context,
          now: new Date(),
        })
        if (received) data.receivedAt = received
        // «Акції» / `?promo=1` (polish 2, Г3): Payload `where` cannot compare two
        // columns, so `oldPrice > price` is kept here on every write — the admin,
        // the KeyCRM price round, `prom:sync` and imports all go through it.
        data.onSale = onSaleForWrite(data, originalDoc)
        // When an existing product's SKU changes, remember the old one so its
        // former URL (/product/<slug>-<oldSku>) can 301 to the new one (§5).
        if (
          operation === 'update' &&
          !context?.[SKIP_PREVIOUS_SKU] &&
          originalDoc?.sku &&
          data.sku &&
          data.sku !== originalDoc.sku
        ) {
          data.previousSkus = mergePreviousSkus(
            Array.isArray(data.previousSkus) ? (data.previousSkus as string[]) : [],
            originalDoc.sku as string,
            data.sku as string,
          )
        }
        return data
      },
      async ({ data, originalDoc, operation, context, req }) => {
        // «Російська версія» marks (STAGE_RU_1): only the system ru write
        // (`RU_SYSTEM_WRITE`) sets them; a person's save keeps the stored ones,
        // and a save in the ru locale that changes the name / condition+specs
        // marks that group «вручну» — compared with the stored ru, no fallback.
        if (operation === 'update' && originalDoc && !context?.[RU_SYSTEM_WRITE]) {
          const kept = (originalDoc.ruAuto ?? {}) as Record<string, unknown>
          const marks: Record<string, unknown> = {
            nameMode: kept.nameMode ?? null,
            nameStamp: kept.nameStamp ?? null,
            attrsMode: kept.attrsMode ?? null,
            attrsStamp: kept.attrsStamp ?? null,
          }
          // Only a person (`req.user`) marks «вручну»: a script's ru write without
          // the flag (Prom import) is not a hand edit.
          if (req.locale === 'ru' && req.user) {
            const stored = (await req.payload.findByID({
              collection: 'products',
              id: originalDoc.id as number,
              locale: 'all',
              fallbackLocale: false,
              depth: 0,
              overrideAccess: true,
              // No `req`: the Local API would set `req.locale = 'all'` on it and
              // the save that follows would drop the ru values. The stored doc is
              // committed data — reading it outside the transaction is the same.
            })) as unknown as StoredAllLocales
            const edit = detectManualRu(data, stored)
            if (edit.name) marks.nameMode = 'manual'
            if (edit.attrs) marks.attrsMode = 'manual'
          }
          data.ruAuto = marks
        }
        return data
      },
    ],
    afterChange: [
      // Р92 (STAGE_PRICE_SYNC_1): a price change of a product with a promId goes
      // to the Prom queue (`price-pushes`), behind PROM_PRICE_PUSH.
      async ({ doc, previousDoc, operation, req, context }) => {
        // A system ru write never changes the price (STAGE_RU_1).
        if (context?.[RU_SYSTEM_WRITE]) return doc
        await promPriceAfterChange({ doc, previousDoc, operation, req })
        return doc
      },
    ],
  },
  fields: [
    // ---------------------------------------------------------- identifiers
    {
      type: 'row',
      fields: [
        {
          name: 'sku',
          type: 'text',
          required: true,
          unique: true,
          index: true,
          label: 'Артикул',
          admin: {
            description:
              'Такий самий, як у картці KeyCRM, — за ним сайт і KeyCRM знаходять товар. Для нового товару можна не заповнювати — сайт видасть артикул сам.',
          },
        },
        {
          name: 'promId',
          type: 'text',
          label: 'Номер оголошення на Prom',
          admin: { description: 'Можна не заповнювати, якщо товару немає на Prom.' },
        },
      ],
    },
    {
      // KeyCRM ids (stage 6, KEYCRM_PLAN §3.4 п. 1). The stock webhook carries the
      // offer id; our sku can change (previousSkus), while KeyCRM changes a sku only
      // by product id. Filled by the worker (new product) or `keycrm:link-ids`.
      name: 'keycrmOfferId',
      type: 'number',
      index: true,
      admin: { hidden: true, readOnly: true },
      label: 'Номер пропозиції в KeyCRM',
    },
    {
      name: 'keycrmProductId',
      type: 'number',
      admin: { hidden: true, readOnly: true },
      label: 'Номер товару в KeyCRM',
    },
    {
      name: 'oem',
      type: 'array',
      label: 'OEM-номери',
      labels: { singular: 'OEM-номер', plural: 'OEM-номери' },
      fields: [{ name: 'number', type: 'text', required: true, label: 'Номер' }],
    },
    {
      name: 'oemNormalized',
      type: 'text',
      hasMany: true,
      index: true,
      admin: { hidden: true, readOnly: true },
    },
    {
      name: 'crossNumbers',
      type: 'array',
      label: 'Крос-номери / замінники',
      labels: { singular: 'Крос-номер', plural: 'Крос-номери' },
      admin: {
        // Р52: cross numbers take part in search and in alternatives matching, as OEM (within the type).
        description:
          'Номери деталей-замінників. Сайт шукає за ними так само, як за OEM, і підбирає схожі деталі того ж типу. Можна не заповнювати.',
      },
      fields: [{ name: 'number', type: 'text', required: true, label: 'Номер' }],
    },
    {
      name: 'crossNormalized',
      type: 'text',
      hasMany: true,
      index: true,
      admin: { hidden: true, readOnly: true },
    },
    {
      // Old SKUs this product has had (Stage 8a §5). The SKU is part of the
      // product URL and will change, so the previous address must 301 to the
      // new one; the product route resolves a stale SKU through this list.
      // Maintained automatically by the beforeChange hook — never edited by hand.
      name: 'previousSkus',
      type: 'text',
      hasMany: true,
      index: true,
      admin: { hidden: true, readOnly: true },
    },
    // ---------------------------------------------------------- content
    { name: 'name', type: 'text', required: true, localized: true, label: 'Назва' },
    // NOT unique (owner 02.12): the product is found by the sku in the URL tail,
    // not by slug, and a slug built from the name alone can repeat across parts.
    slugField('name', { unique: false }),
    {
      type: 'row',
      fields: [
        {
          name: 'partType',
          type: 'relationship',
          relationTo: 'part-types',
          required: true,
          label: 'Тип деталі',
          admin: { description: 'Від типу залежить категорія товару на сайті.' },
        },
        {
          name: 'position',
          type: 'select',
          label: 'Розташування',
          options: POSITION_OPTIONS,
          admin: {
            description:
              'Для деяких типів обовʼязкове (ліва/права, передня/задня) — інакше товар не збережеться.',
          },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'category',
          type: 'relationship',
          relationTo: 'categories',
          required: true,
          label: 'Категорія',
          admin: { readOnly: true, description: 'Ставиться сама за типом деталі.' },
        },
        { name: 'model', type: 'relationship', relationTo: 'models', label: 'Модель (покоління)' },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'alsoFits',
          type: 'relationship',
          relationTo: 'models',
          hasMany: true,
          label: 'Також підходить на моделі',
        },
        {
          name: 'donor',
          type: 'relationship',
          relationTo: 'donors',
          label: 'Авто-донор (№ авто)',
        },
      ],
    },
    { name: 'description', type: 'richText', localized: true, label: 'Опис' },
    {
      // Whether to show the manual `description` on the site (owner 03.12). The
      // site builds the «Опис» paragraph from the product data itself, so this
      // field is extra. Default on; the Prom import creates products with it OFF
      // (their text is chopped) and the migration turns it off for every existing
      // product with a promId. The text stays in the DB and in search regardless.
      name: 'showDescription',
      type: 'checkbox',
      defaultValue: true,
      label: 'Показувати ручний опис на сайті',
      admin: {
        description:
          'Сайт завжди пише опис сам із даних товару. Увімкніть, щоб під ним показати ще й текст із поля «Опис».',
      },
    },
    {
      // Read-only preview of the auto «Опис» paragraph the site builds from this
      // product (owner 03.12, commit 2). Not a stored field — the component fetches
      // the server-built uk text from the collection endpoint below.
      name: 'siteDescriptionPreview',
      type: 'ui',
      admin: {
        components: {
          Field: '/payload/components/SiteDescriptionPreview#SiteDescriptionPreview',
        },
      },
    },
    // ---------------------------------------------------------- condition
    {
      type: 'row',
      fields: [
        {
          name: 'conditionLabel',
          type: 'select',
          required: true,
          defaultValue: 'used',
          label: 'Стан',
          options: [
            { label: 'Б/в, перевірений', value: 'used_checked' },
            { label: 'Б/в', value: 'used' },
            { label: 'Б/в, з дефектами', value: 'used_defects' },
            { label: 'Новий', value: 'new' },
          ],
        },
        {
          name: 'isOriginal',
          type: 'select',
          label: 'Оригінал / аналог',
          // Only the Google feed (brand / mpn) reads it — audit 18.12.
          admin: { description: 'На сайті не показується — для фіду Google Merchant.' },
          options: [
            { label: 'Оригінал', value: 'original' },
            { label: 'Аналог', value: 'analog' },
          ],
        },
      ],
    },
    {
      name: 'conditionText',
      type: 'textarea',
      required: true,
      localized: true,
      label: 'Опис стану',
      // Р34: condition text is required, «Без зауважень» is fine.
      admin: { description: 'Обовʼязково. Якщо зауважень немає — напишіть «Без зауважень».' },
    },
    {
      name: 'defectPhotos',
      type: 'upload',
      relationTo: 'media',
      hasMany: true,
      label: 'Фото дефектів',
    },
    // Nothing on the site reads it (audit 18.12) — hidden, data kept.
    {
      name: 'completeness',
      type: 'textarea',
      localized: true,
      label: 'Комплектність',
      admin: { hidden: true },
    },
    // ---------------------------------------------------------- specs
    {
      name: 'specValues',
      type: 'array',
      label: 'Характеристики категорії',
      labels: { singular: 'Характеристика', plural: 'Характеристики' },
      admin: {
        description: 'Характеристики, які задані для категорії товару (наприклад, обʼєм двигуна).',
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'key', type: 'text', label: 'Ключ' },
            { name: 'label', type: 'text', required: true, localized: true, label: 'Назва' },
            { name: 'value', type: 'text', required: true, localized: true, label: 'Значення' },
          ],
        },
      ],
    },
    {
      name: 'specs',
      type: 'array',
      label: 'Додатково',
      labels: { singular: 'Характеристика', plural: 'Характеристики' },
      // Р6: Prom import specs that matched no category template.
      admin: {
        description:
          'Інші характеристики, які не входять у шаблон категорії (переважно прийшли з Prom). Можна не заповнювати.',
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'label', type: 'text', required: true, localized: true, label: 'Назва' },
            { name: 'value', type: 'text', required: true, localized: true, label: 'Значення' },
          ],
        },
      ],
    },
    {
      name: 'photos',
      type: 'upload',
      relationTo: 'media',
      hasMany: true,
      label: 'Фото та відео',
      admin: {
        description:
          'Порядок змінюйте перетягуванням. Перше фото — головне. Відео (файл mp4) ставте останнім.',
      },
    },
    // ---------------------------------------------------------- commerce
    {
      type: 'row',
      fields: [
        {
          name: 'price',
          type: 'number',
          required: true,
          min: 1,
          label: 'Ціна, ₴',
          // Р92 (STAGE_PRICE_SYNC_1): with prices from KeyCRM a linked product's
          // price is KeyCRM's — read-only here (the worker writes it with
          // overrideAccess), changed in the KeyCRM card.
          access: {
            update: ({ doc }) =>
              !(
                isPriceFromKeycrm() &&
                (doc as { keycrmOfferId?: unknown } | undefined)?.keycrmOfferId != null
              ),
          },
          admin: {
            components: {
              Description: {
                path: '/payload/components/prices/PriceFromKeycrmHint#PriceFromKeycrmHint',
                clientProps: { enabled: isPriceFromKeycrm() },
              },
            },
          },
          validate: (value: unknown) =>
            typeof value === 'number' && value > 0 ? true : 'Ціна має бути більшою за 0.',
        },
        {
          // Скидка (polish 2, DEV_CONTEXT §5): the full price before the discount,
          // whole hryvnias. Not in KeyCRM — editable on linked products too.
          name: 'oldPrice',
          type: 'number',
          min: 1,
          label: 'Стара ціна',
          admin: {
            components: {
              Description: '/payload/components/prices/OldPriceHint#OldPriceHint',
            },
          },
          validate: validateOldPrice,
        },
      ],
    },
    {
      // `oldPrice > price`, kept by the beforeChange hook (Г3) — «Акції» and
      // `?promo=1` filter on it. Never edited by hand.
      name: 'onSale',
      type: 'checkbox',
      defaultValue: false,
      admin: { hidden: true, readOnly: true },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'warrantyDays',
          type: 'number',
          required: true,
          min: 0,
          defaultValue: 14,
          label: 'Гарантія, днів',
          admin: { description: 'Поставте 0, якщо гарантії немає, — тоді на сайті її не видно.' },
        },
        {
          name: 'quantity',
          type: 'number',
          required: true,
          min: 0,
          defaultValue: 1,
          label: 'Доступно, шт',
          // Р19: available = KeyCRM in_stock − in_reserve.
          admin: {
            description:
              'Скільки можна купити. Для товару, повʼязаного з KeyCRM, число приходить з KeyCRM само.',
          },
        },
      ],
    },
    {
      name: 'inReserve',
      type: 'number',
      min: 0,
      defaultValue: 0,
      label: 'У резерві, шт',
      admin: {
        position: 'sidebar',
        description:
          // Р39: available 0 + reserve > 0 → «Заброньовано»; available 0 + reserve 0 → «Продано».
          'Приходить з KeyCRM. Якщо доступно 0, а в резерві є — на сайті «Заброньовано»; якщо і там 0 — «Продано».',
      },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'status',
          type: 'select',
          required: true,
          defaultValue: 'in_stock',
          label: 'Статус',
          options: [
            { label: 'В наявності', value: 'in_stock' },
            { label: 'Продано', value: 'sold' },
            { label: 'Прихований', value: 'hidden' },
          ],
        },
        {
          name: 'pickupPoint',
          type: 'relationship',
          relationTo: 'pickup-points',
          label: 'Пункт видачі (де лежить)',
        },
      ],
    },
    {
      name: 'receivedAt',
      type: 'date',
      label: 'Дата надходження',
      admin: {
        position: 'sidebar',
        description:
          // Р9: «Нове» = 30 days from this date; the Prom import leaves it empty.
          'Від цієї дати товар 30 днів показується як «Нове». Ставиться сама при створенні товару. Порожньо — не новинка.',
      },
    },
    {
      name: 'soldAt',
      type: 'date',
      label: 'Продано (дата)',
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Ставиться сама, коли товар продано.',
      },
    },
    // ---------------------------------------------------------- flags
    {
      name: 'featured',
      type: 'checkbox',
      defaultValue: false,
      label: 'Акційна (бігуча рамка)',
      admin: {
        position: 'sidebar',
        description: 'Виділяє картку товару на сайті рамкою, що рухається.',
      },
    },
    {
      name: 'pinnedNew',
      type: 'checkbox',
      defaultValue: false,
      label: 'Закріпити як новинку',
      admin: { position: 'sidebar' },
    },
    {
      name: 'seasonalDecor',
      type: 'checkbox',
      defaultValue: false,
      label: 'Святкова наклейка',
      admin: { position: 'sidebar' },
    },
    {
      // Manual correction of the "bulky → prepayment" flag the part type sets
      // (PROJECT_CONTEXT §1, DEV_CONTEXT §5). `auto` = use partTypes.bulky;
      // `bulky`/`small` override it for this part. Read in src/lib/rules/bulky.ts.
      name: 'bulkyOverride',
      type: 'select',
      defaultValue: 'auto',
      label: 'Габаритність (поправка до типу)',
      options: [
        { label: 'За типом деталі', value: 'auto' },
        { label: 'Габаритна (потрібна передплата)', value: 'bulky' },
        { label: 'Невелика (до 5 кг)', value: 'small' },
      ],
      admin: { position: 'sidebar' },
    },
    // ---------------------------------------------------------- manual picks
    {
      name: 'boughtTogether',
      type: 'relationship',
      relationTo: 'products',
      hasMany: true,
      label: 'З цим купують (закріплення)',
      admin: {
        description:
          'Сайт підбирає такі товари сам. Тут можна додати свої — вони стануть першими. Можна не заповнювати.',
      },
    },
    {
      name: 'alternatives',
      type: 'relationship',
      relationTo: 'products',
      hasMany: true,
      label: 'Альтернативи (закріплення)',
      admin: {
        description:
          'Сайт підбирає схожі деталі сам. Тут можна додати свої — вони стануть першими. Можна не заповнювати.',
      },
    },
    // ---------------------------------------------------------- seo + import
    {
      name: 'searchKeywords',
      type: 'textarea',
      localized: true,
      label: 'Пошукові запити (приховано)',
      admin: {
        hidden: true,
        // From Prom «Пошукові_запити»; used by search (stage 4).
        description: 'Слова з Prom, за якими товар знаходиться в пошуку.',
      },
    },
    seoFields(),
    {
      name: 'needsTranslation',
      type: 'checkbox',
      defaultValue: false,
      label: 'Потребує перекладу (імпорт)',
      // Nothing sets or reads it (audit 18.12) — hidden, data kept.
      admin: {
        hidden: true,
        position: 'sidebar',
        description: 'Ставиться сама, коли з Prom прийшов лише російський текст.',
      },
    },
    // Import review queue (Prom import). `needsReview` is the filterable flag
    // («на перевірці»); `reviewReasons` lists why (shown in the product card).
    // A reviewed product is created `hidden` and published after a human check.
    {
      name: 'needsReview',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      label: 'На перевірці (імпорт)',
      admin: {
        position: 'sidebar',
        description:
          'Під час імпорту з даними щось не так. Перевірте товар (причини — нижче) і зніміть позначку.',
      },
    },
    {
      name: 'reviewReasons',
      type: 'select',
      hasMany: true,
      label: 'Причини перевірки',
      options: REVIEW_REASON_OPTIONS,
      admin: {
        position: 'sidebar',
        condition: (data) => Boolean(data?.needsReview),
        description: 'Чому товар на перевірці. Ставиться під час імпорту.',
      },
    },
    {
      // «Імпорт товарів» (batch 26, ARCH §4.1): the batch that created the
      // product — «товари партії», deleting the batch drafts. Empty for every
      // product created any other way.
      name: 'importBatch',
      type: 'relationship',
      relationTo: 'import-batches',
      index: true,
      label: 'Партія імпорту',
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Імпорт, яким створено товар. Порожньо — товар створено інакше.',
      },
    },
    {
      // Life cycle of a product created after batch 26 (ARCH §2.2, §3): `legacy`
      // — every product made before it (the migration's DB default), the Prom
      // import and the seed; `draft` — created by «Імпорт товарів» or by hand in
      // the admin; `awaiting_keycrm` — published, hidden until KeyCRM has it
      // with stock; `open` — opened by the site. Read-only: only the import,
      // «Опублікувати» and the KeyCRM link change it (the admin form cannot —
      // see the beforeChange hook). Public predicate: `availability.ts`.
      name: 'lifecycle',
      type: 'select',
      required: true,
      defaultValue: 'legacy',
      index: true,
      label: 'Публікація нового товару',
      // Shown read-only; changed by «Опублікувати», the import and the KeyCRM link.
      options: [
        { label: 'Старий товар', value: 'legacy' },
        { label: 'Чернетка', value: 'draft' },
        { label: 'Очікує KeyCRM', value: 'awaiting_keycrm' },
        { label: 'Відкрито', value: 'open' },
      ],
      admin: {
        position: 'sidebar',
        readOnly: true,
        description:
          'Новий товар зʼявляється на сайті після публікації і коли в KeyCRM є залишок. «Старий товар» — показується як завжди.',
      },
    },
    {
      // First «Опублікувати» (26.3). Empty — never published: only such drafts
      // may be removed with «Видалити чернетки партії» (26.2b).
      name: 'firstPublishedAt',
      type: 'date',
      admin: { hidden: true, readOnly: true },
      label: 'Вперше опубліковано',
    },
    {
      // «Не передано в KeyCRM» (batch 26, ARCH §17): why a published new product
      // did not open by itself. Set and cleared only by the site (the KeyCRM
      // link, the stock webhook, the reconcile); a product leaves the list when
      // the reason is gone. 26.3: `no_stock`, `mismatch`; the rest — 26.4–26.5.
      name: 'keycrmIssue',
      type: 'select',
      index: true,
      label: 'Не передано в KeyCRM',
      options: KEYCRM_ISSUE_OPTIONS,
      admin: {
        position: 'sidebar',
        readOnly: true,
        description:
          'Чому опублікований товар ще не зʼявився на сайті. Зникає само, коли причину усунуто.',
      },
    },
    {
      name: 'keycrmIssueText',
      type: 'text',
      label: 'Не передано в KeyCRM: деталі',
      admin: { position: 'sidebar', readOnly: true },
    },
    {
      name: 'keycrmIssueAt',
      type: 'date',
      label: 'Не передано в KeyCRM: з',
      admin: { hidden: true, readOnly: true },
    },
    {
      // «Опублікувати» / «Повернути в чернетку» of a new product (26.3).
      name: 'publishControls',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: { Field: '/payload/components/product-import/PublishControls#PublishControls' },
      },
    },
    {
      // `<batchId>:<rowKey>` (ARCH §4.2) — unique, so a repeated click, a broken
      // connection or a worker restart never creates a second product for the
      // same row. Empty (NULL) outside the import.
      name: 'importKey',
      type: 'text',
      unique: true,
      admin: { hidden: true, readOnly: true },
      label: 'Ключ рядка імпорту',
    },
    {
      // «Російська версія» service marks (STAGE_RU_1, owner 20.12): per group —
      // the name; condition + «Додатково». Mode «авто» = written by the site from
      // the uk text and the dictionary; «вручну» = changed by a person in the ru
      // locale, the site never touches it again. Stamp = hash of the group's uk
      // values + hash of the published dictionary at the last system write.
      type: 'collapsible',
      label: 'Російська версія (службове)',
      admin: { position: 'sidebar', initCollapsed: true },
      fields: [
        {
          name: 'ruAuto',
          type: 'group',
          label: false,
          admin: {
            readOnly: true,
            description:
              'Російську назву, стан і характеристики сайт заповнює сам. «вручну» — їх змінили в російській версії, сайт їх більше не чіпає.',
          },
          fields: [
            {
              name: 'nameMode',
              type: 'select',
              label: 'Назва',
              options: RU_MODE_OPTIONS,
            },
            { name: 'nameStamp', type: 'text', label: 'Назва: відбиток' },
            {
              name: 'attrsMode',
              type: 'select',
              label: 'Стан і характеристики',
              options: RU_MODE_OPTIONS,
            },
            { name: 'attrsStamp', type: 'text', label: 'Стан і характеристики: відбиток' },
          ],
        },
      ],
    },
  ],
  endpoints: [
    {
      // Server-built uk «Опис» paragraph for the admin preview (owner 03.12,
      // commit 2). Same builder as the product page; read-only, staff only.
      path: '/:id/site-description',
      method: 'get',
      handler: async (req) => {
        const user = req.user
        if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
          return Response.json({ error: 'forbidden' }, { status: 403 })
        }
        const id = (req.routeParams as { id?: string } | undefined)?.id
        if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
        const product = await req.payload
          .findByID({ collection: 'products', id, locale: 'uk', depth: 2 })
          .catch(() => null)
        if (!product) return Response.json({ error: 'not found' }, { status: 404 })
        const [seo, settings, pickups] = await Promise.all([
          req.payload.findGlobal({ slug: 'seo', locale: 'uk', depth: 0 }),
          req.payload.findGlobal({ slug: 'settings', locale: 'uk', depth: 1 }),
          req.payload.find({ collection: 'pickup-points', locale: 'uk', depth: 0, limit: 50 }),
        ])
        const defaultCity = (pickups.docs.find((p) => p.isDefault) ?? pickups.docs[0])?.name ?? null
        const sold =
          availability({
            status: product.status,
            quantity: product.quantity,
            inReserve: product.inReserve ?? 0,
          }) === 'sold'
        const text = productAutoDescription(seo, product, {
          sold,
          locale: 'uk', // admin preview of the uk «Опис»
          cutoffHour: settings.dispatchCutoffHour ?? null,
          defaultCity,
        })
        return Response.json({ text })
      },
    },
  ],
}
