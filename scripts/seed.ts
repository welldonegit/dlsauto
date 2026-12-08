import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync } from 'fs'
import path from 'path'

import { getPayload, type Payload } from 'payload'

import config from '../src/payload.config'

import { CATEGORIES, PART_TYPES, MODELS, type SpecTemplateEntry } from './seed/catalog-reference'

/**
 * Database seed (DEV_CONTEXT §4–6, CATALOG_PLAN). Reference data comes strictly
 * from docs/products: the 9 categories with their characteristic templates, the
 * 107 part types (with side rule, broad flag and "з цим купують" links), the 37
 * models (twins as separate records, compatibility via alsoFits). Products are
 * ~26 real in-stock items from the Prom export, curated to exercise the matching
 * rules; they live in scripts/seed/fixtures/prom-sample.json (+ photos/), built
 * once offline. Idempotent — re-running upserts by natural key, never duplicates.
 *
 * Run: `pnpm db:seed` (needs DATABASE_URL + PAYLOAD_SECRET).
 */

const EXPORT = path.resolve('docs/design-export')
const FIX = path.resolve('scripts/seed/fixtures')
// «Оплата» card value of the home benefits block (owner 05.12: shorter, it used to
// push the page wider than a phone screen). ru is written after the uk layout.
const PAYMENT_VALUE_UK = 'Післяплата / рахунок'

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
}

type FixtureProduct = {
  sku: string
  promId: string
  name: { uk: string; ru: string }
  partType: string
  position: string
  model: string | null
  alsoFits: string[]
  donor: string | null
  oem: string[]
  crossNumbers?: string[]
  price: number
  conditionLabel: string
  conditionText: { uk: string; ru: string }
  warrantyDays: number
  quantity: number
  status: string
  inReserve?: number
  photos: string[]
  searchKeywords: { uk: string; ru: string }
  specValues: { key: string; label: string; value: string }[]
  featured?: boolean
  discountPercent?: number
  pinnedNew?: boolean
  receivedAt?: string
  _demo_defectFromPhoto?: boolean
}

async function run(): Promise<void> {
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[seed] ${m}`)

  // Two buckets (owner 30.11): reference (brands, categories, part types, models,
  // pickup points, settings, pages, search synonyms) runs everywhere and never
  // touches products; demo (donors + DLS-3C-… products + sample reviews) runs
  // only with `--demo`, for dev/tests. Reference is idempotent and safe to
  // re-run next to imported products and manual edits.
  const includeDemo = process.argv.includes('--demo')

  // ---------------------------------------------------------------- helpers
  type Coll = Parameters<Payload['find']>[0]['collection']

  async function upsert(
    collection: Coll,
    where: Record<string, unknown>,
    data: Record<string, unknown>,
  ): Promise<number> {
    const existing = await payload.find({ collection, where: where as never, limit: 1, depth: 0 })
    if (existing.docs[0]) {
      const updated = await payload.update({
        collection,
        id: existing.docs[0].id as number,
        data: data as never,
      })
      return updated.id as number
    }
    const created = await payload.create({ collection, data: data as never })
    return created.id as number
  }

  const mediaCache = new Map<string, number>()
  async function mediaFrom(
    baseDir: string,
    relPath: string,
    alt: string,
    name?: string,
  ): Promise<number> {
    const key = name ?? path.basename(relPath)
    if (mediaCache.has(key)) return mediaCache.get(key)!
    const existing = await payload.find({
      collection: 'media',
      where: { filename: { equals: key } },
      limit: 1,
      depth: 0,
    })
    if (existing.docs[0]) {
      mediaCache.set(key, existing.docs[0].id as number)
      return existing.docs[0].id as number
    }
    const buf = readFileSync(path.resolve(baseDir, relPath))
    const ext = path.extname(key).toLowerCase()
    const created = await payload.create({
      collection: 'media',
      data: { alt },
      file: {
        data: buf,
        mimetype: MIME[ext] ?? 'application/octet-stream',
        name: key,
        size: buf.length,
      },
    })
    mediaCache.set(key, created.id as number)
    return created.id as number
  }
  const media = (relPath: string, alt: string, name?: string) =>
    mediaFrom(EXPORT, relPath, alt, name)
  const fixturePhoto = (fn: string, alt: string) => mediaFrom(path.join(FIX, 'photos'), fn, alt)

  // ---------------------------------------------------------------- brands
  // Brands are exactly those present in the 37 models. Logo basenames from the
  // export (mono + colour). Great Wall has no logo asset in the export yet —
  // seeded logo-less (open question for the owner).
  const LOGO: Record<string, string | null> = {
    Mitsubishi: 'mitsubishi',
    Ford: 'ford',
    Mazda: 'mazda',
    Nissan: 'nissan',
    Jeep: 'jeep',
    Volkswagen: 'volkswagen',
    Kia: 'kia',
    Hyundai: 'hyundai',
    Toyota: 'toyota',
    'Mercedes-Benz': 'mercedes',
    SsangYong: 'ssangyong',
    Volvo: 'volvo',
    BMW: 'bmw',
    Fiat: 'fiat',
    Isuzu: 'isuzu',
    Peugeot: 'peugeot',
    'Great Wall': null,
  }
  // Brands are created in first-seen order from MODELS; `brands` is `orderable`
  // so insertion order becomes `_order` — the one source of order (ADR 007). No
  // numeric `sortOrder` field exists; the data layer sorts brands/models by
  // `_order` (Payload's defaultSort for orderable collections).
  const brandNames = [...new Set(MODELS.map((m) => m.brand))]
  const brandId = new Map<string, number>()
  for (const name of brandNames) {
    const file = LOGO[name]
    const slug =
      file === 'mercedes' ? 'mercedes-benz' : (file ?? name.toLowerCase().replace(/\s+/g, '-'))
    const data: Record<string, unknown> = { name, slug, published: true }
    if (file) {
      data.logoMono = await media(`assets/logos/${file}.svg`, `${name} логотип`, `${file}-mono.svg`)
      data.logoColor = await media(
        `assets/logos/color/${file}.svg`,
        `${name} логотип кольоровий`,
        `${file}-color.svg`,
      )
    }
    brandId.set(name, await upsert('brands', { slug: { equals: slug } }, data))
  }
  log(`brands: ${brandId.size}`)

  // ---------------------------------------------------------------- categories
  // 9 categories (CATALOG_PLAN §6) with specTemplate (dovidnyk «Характеристики»).
  // Photos are the export bento cut-outs / placeholders — real cut-outs later.
  const CAT_PHOTO: Record<string, string> = {
    dvyguny: 'uploads/cat-engine2 1.png',
    'kuzovni-detali': 'uploads/part-pickup-hub2 1.png',
    'pidviska-ta-khodova': 'uploads/cat-suspension2 1.png',
    'navisni-agregaty': 'uploads/cat-electric2 1.png',
    'kpp-ta-rozdatky': 'uploads/2 1.png',
    'palyvna-aparatura': 'uploads/cat-engine2 1.png',
    'navisne-obladnannya': 'uploads/part-pickup-hub2 1.png',
    'shyny-ta-dysky': 'uploads/cat-wheels2 1.png',
    inshe: 'uploads/part-pickup-hub2 1.png',
  }
  const catId = new Map<string, number>() // slug → id

  /** Build specTemplate payload; resolve requiredForTypes via ptResolver if given. */
  function specTemplate(
    entries: SpecTemplateEntry[],
    ptResolver?: (name: string) => number | undefined,
  ): Record<string, unknown>[] {
    return entries.map((e) => ({
      key: e.key,
      name: e.name,
      type: e.type,
      ...(e.unit ? { unit: e.unit } : {}),
      required: !!e.required,
      ...(e.options ? { options: e.options.map((value) => ({ value })) } : {}),
      ...(ptResolver && e.requiredForTypes
        ? {
            requiredForTypes: e.requiredForTypes
              .map((n) => ptResolver(n))
              .filter((x): x is number => x != null),
          }
        : {}),
    }))
  }

  // CATEGORIES is in the client's Р51 site display order (Двигуни, Кузовні, Підвіска,
  // Навісні агрегати, КПП, Паливна, Навісне обладнання, Шини та диски, Інше). The
  // collection is `orderable` → created rows get a sequential `_order`, so insertion
  // order IS the site order; getCategoryTree / catalog facets sort by `_order`.
  for (const c of CATEGORIES) {
    const photo = CAT_PHOTO[c.slug]
      ? await media(CAT_PHOTO[c.slug], `${c.name} — фото категорії`)
      : undefined
    const id = await upsert(
      'categories',
      { slug: { equals: c.slug } },
      {
        name: c.name,
        slug: c.slug,
        ...(photo ? { photo } : {}),
        specTemplate: specTemplate(c.specTemplate), // requiredForTypes added below
        published: true,
      },
    )
    catId.set(c.slug, id)
  }
  log(`categories: ${catId.size}`)

  // ---------------------------------------------------------------- part types
  // 107 types (dovidnyk). relatedTypes resolved in a second pass once all ids
  // exist. Natural key = name (unique in the reference).
  //
  // Default «bulky» set (client 01.12, pending confirmation): large body and
  // drivetrain parts that ship separately → prepayment required (DEV_CONTEXT §5).
  // The owner confirms/edits the list in the admin (part type → «Габаритна»).
  const BULKY_TYPES = new Set<string>([
    'Двигун у зборі',
    'Блок циліндрів / ГБЦ',
    'АКПП',
    'МКПП',
    'Роздатка',
    'Міст у зборі',
    'Редуктор / диференціал',
    'Кардан',
    'Піввісь',
    'Двері',
    'Капот',
    'Бампер',
    'Крило',
    'Рама / кабіна / кузов',
    'Балка / підрамник',
  ])
  const ptId = new Map<string, number>() // name → id
  for (const t of PART_TYPES) {
    const id = await upsert(
      'part-types',
      { name: { equals: t.name } },
      {
        name: t.name,
        category: catId.get(t.categorySlug),
        positionRule: t.positionRule,
        broad: t.broad,
        bulky: BULKY_TYPES.has(t.name),
      },
    )
    ptId.set(t.name, id)
  }
  // Second pass: "з цим купують" links.
  for (const t of PART_TYPES) {
    if (!t.related.length) continue
    await payload.update({
      collection: 'part-types',
      id: ptId.get(t.name)!,
      data: {
        relatedTypes: t.related
          .filter((r) => ptId.has(r.type))
          .map((r) => ({ type: ptId.get(r.type), side: r.side })),
      },
    })
  }
  // Fill categories' requiredForTypes now that part type ids exist.
  for (const c of CATEGORIES) {
    if (!c.specTemplate.some((e) => e.requiredForTypes?.length)) continue
    await payload.update({
      collection: 'categories',
      id: catId.get(c.slug)!,
      data: { specTemplate: specTemplate(c.specTemplate, (n) => ptId.get(n)) },
    })
  }
  log(`part types: ${ptId.size} (broad ${PART_TYPES.filter((t) => t.broad).length})`)

  // ---------------------------------------------------------------- models
  // 37 generations (twins as separate records, Р11). Compatibility via alsoFits
  // in a second pass once ids exist.
  const modelId = new Map<string, number>() // slug → id
  for (const m of MODELS) {
    const id = await upsert(
      'models',
      { slug: { equals: m.slug } },
      {
        brand: brandId.get(m.brand),
        name: m.name,
        slug: m.slug,
        skuPrefix: m.skuPrefix,
        ...(m.gen ? { generation: m.gen } : {}),
        ...(m.from ? { yearFrom: m.from } : {}),
        ...(m.to ? { yearTo: m.to } : {}),
        bodyType: m.body,
        ...(m.twinName ? { twinName: m.twinName } : {}),
        published: true,
      },
    )
    modelId.set(m.slug, id)
  }
  // Twin compatibility (Navara↔Pathfinder, Ranger↔BT-50) lives on products via
  // `alsoFits` (Р11), not on the model — the model only carries `twinName`.
  log(`models: ${modelId.size}`)

  // ---------------------------------------------------------------- pickup points
  const zp = await upsert(
    'pickup-points',
    { name: { equals: 'Запоріжжя' } },
    {
      name: 'Запоріжжя',
      address: 'Південне шосе, 64',
      phone: '+380 96 640 13 57',
      schedule: { dayFrom: '1', dayTo: '6', openHour: 9, closeHour: 17 },
      mapCoords: { lat: 47.8388, lng: 35.1396 },
      isDefault: true,
      published: true,
    },
  )
  await upsert(
    'pickup-points',
    { name: { equals: 'Дніпро' } },
    {
      name: 'Дніпро',
      address: 'вул. [адреса]',
      schedule: { dayFrom: '1', dayTo: '6', openHour: null, closeHour: null },
      mapCoords: { lat: 48.4647, lng: 35.0462 },
      isDefault: false,
      // Planned, not operating yet (01.12) — kept in the DB (ADR 0004) but hidden
      // from the site. Publish once the point opens.
      published: false,
    },
  )
  log('pickup points: 2 (Дніпро unpublished)')

  // ---------------------------------------------------------------- lexical builders
  type LexNode = Record<string, unknown>
  const txt = (t: string): LexNode => ({
    type: 'text',
    detail: 0,
    format: 0,
    mode: 'normal',
    style: '',
    text: t,
    version: 1,
  })
  const para = (t: string): LexNode => ({
    type: 'paragraph',
    format: '',
    indent: 0,
    version: 1,
    direction: 'ltr',
    children: [txt(t)],
  })
  const h2 = (t: string): LexNode => ({
    type: 'heading',
    tag: 'h2',
    format: '',
    indent: 0,
    version: 1,
    direction: 'ltr',
    children: [txt(t)],
  })
  const ul = (items: string[]): LexNode => ({
    type: 'list',
    listType: 'bullet',
    start: 1,
    tag: 'ul',
    format: '',
    indent: 0,
    version: 1,
    direction: 'ltr',
    children: items.map((t, i) => ({
      type: 'listitem',
      value: i + 1,
      format: '',
      indent: 0,
      version: 1,
      direction: 'ltr',
      children: [txt(t)],
    })),
  })
  const doc = (children: LexNode[]) => ({
    root: { type: 'root', format: '', indent: 0, version: 1, direction: 'ltr', children },
  })
  const richText = (t: string) => doc([para(t)])

  // -------------------------------------------------- demo (donors + products)
  // Gated behind --demo: dev/test data only. Not run by `pnpm db:seed`.
  if (includeDemo) {
    // ---------------------------------------------------------------- donors
    // Created from the fixture ("№ авто" labels), model resolved by slug (Р41).
    const donorId = new Map<string, number>()
    const fixture = JSON.parse(
      readFileSync(path.join(FIX, 'prom-sample.json'), 'utf8'),
    ) as FixtureProduct[]
    for (const p of fixture) {
      if (!p.donor || donorId.has(p.donor) || !p.model) continue
      const id = await upsert(
        'donors',
        { label: { equals: p.donor } },
        { label: p.donor, model: modelId.get(p.model) },
      )
      donorId.set(p.donor, id)
    }
    log(`donors: ${donorId.size}`)

    // ---------------------------------------------------------------- products
    // ~26 curated real products from the Prom export (fixture). category is derived
    // from partType by the collection hook. ru values set via a localized update.
    const slugify = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9a-яіїєґ]+/giu, '-')
        .replace(/^-+|-+$/g, '')
    let n = 0
    for (const p of fixture) {
      const photos: number[] = []
      for (const fn of p.photos) photos.push(await fixturePhoto(fn, p.name.uk))
      const partType = ptId.get(p.partType)
      if (!partType) {
        log(`! unknown partType "${p.partType}" for ${p.sku} — skipped`)
        continue
      }
      const data: Record<string, unknown> = {
        sku: p.sku,
        promId: p.promId,
        name: p.name.uk,
        slug: slugify(`${p.name.uk}-${p.sku}`),
        partType,
        ...(p.position && p.position !== 'none' ? { position: p.position } : { position: 'none' }),
        ...(p.model ? { model: modelId.get(p.model) } : {}),
        ...(p.alsoFits.length
          ? { alsoFits: p.alsoFits.map((s) => modelId.get(s)).filter(Boolean) }
          : {}),
        ...(p.donor ? { donor: donorId.get(p.donor) } : {}),
        oem: p.oem.map((number) => ({ number })),
        ...(p.crossNumbers?.length
          ? { crossNumbers: p.crossNumbers.map((number) => ({ number })) }
          : {}),
        description: richText(`${p.name.uk}. Знято з авто-донора, перевірено перед продажем.`),
        conditionLabel: p.conditionLabel,
        conditionText: p.conditionText.uk,
        ...(p._demo_defectFromPhoto && photos.length > 1 ? { defectPhotos: [photos[1]] } : {}),
        specValues: p.specValues.map((s) => ({ key: s.key, label: s.label, value: s.value })),
        photos,
        price: p.price,
        ...(p.discountPercent ? { discountPercent: p.discountPercent } : {}),
        warrantyDays: p.warrantyDays,
        quantity: p.quantity,
        ...(p.inReserve ? { inReserve: p.inReserve } : {}),
        status: p.status,
        pickupPoint: zp,
        ...(p.receivedAt ? { receivedAt: `${p.receivedAt}T10:00:00.000Z` } : {}),
        ...(p.featured ? { featured: true } : {}),
        ...(p.pinnedNew ? { pinnedNew: true } : {}),
        searchKeywords: p.searchKeywords.uk,
      }
      const id = await upsert('products', { sku: { equals: p.sku } }, data)
      // ru localized fields. specValues are localized + required: the ru write must
      // carry each row's server-generated id, otherwise Payload treats the array as
      // new rows, drops the uk-locale rows and leaves the required uk label/value
      // empty — the product then fails form validation on any later save. Re-read the
      // uk doc to pick up the row ids and attach ru values to the SAME rows.
      let specValuesRu = p.specValues.map((s) => ({ key: s.key, label: s.label, value: s.value }))
      if (p.specValues.length) {
        const fresh = await payload.findByID({ collection: 'products', id, locale: 'uk' })
        const ids = (fresh.specValues ?? []).map((r) => r.id)
        specValuesRu = p.specValues.map((s, i) => ({
          ...(ids[i] ? { id: ids[i] } : {}),
          key: s.key,
          label: s.label,
          value: s.value,
        }))
      }
      await payload.update({
        collection: 'products',
        id,
        locale: 'ru',
        data: {
          name: p.name.ru,
          conditionText: p.conditionText.ru,
          searchKeywords: p.searchKeywords.ru,
          specValues: specValuesRu,
        } as never,
      })
      n += 1
    }
    log(`products: ${n}`)
  } // end demo (donors + products)

  // ---------------------------------------------------------------- settings
  await payload.updateGlobal({
    slug: 'settings',
    data: {
      phones: [
        { number: '+380 96 640 13 57' },
        { number: '+380 98 640 13 57' },
        { number: '+380 73 640 13 57' },
      ],
      email: 'info@dlsauto.com.ua',
      messengers: {
        telegram: 'https://t.me/dlsauto',
        viber: 'viber://chat?number=%2B380986401357',
      },
      headerNote: 'Відправляємо в день замовлення',
      channelNotes: {
        telegram:
          'Найшвидше. Надішліть фото деталі та номер — відповімо за 5–10 хвилин у робочий час',
        viber: 'Те саме, якщо зручніше у Viber',
        phone: 'Якщо треба обговорити голосом. Пн–Сб 9:00–17:00',
      },
      socials: {
        telegram: 'https://t.me/dlsauto',
        viber: '#',
        tiktok: '#',
        instagram: '#',
        facebook: '#',
      },
      promRating: 4.8,
      promReviewsCount: 48,
      marketplaces: {
        prom: 'https://prom.ua/c4126858-dls-auto-rozborka.html',
        olx: 'https://dlsauto.olx.ua/home/',
        avtopro: 'https://avto.pro/seller/e-zapchast-1002405/',
      },
      minOrder: 500,
      dispatchCutoffHour: 15,
      // «Доставка» + «Приймаємо» на сторінці товара. Тексти нейтральні, з
      // PROJECT_CONTEXT §1 (відкрите питання №1): без обіцянок накладеного платежу
      // чи безкоштовної доставки; оплата — канонічне формулювання. Не суперечать
      // settings (відправка до 15:00, мін. 500 ₴).
      delivery: {
        novaPoshtaNote: 'У відділення або поштомат по всій Україні',
        deliveryNote: 'У відділення по всій Україні',
        tariffNote: 'за тарифом перевізника',
        pickupNote: 'Самовивіз з наших пунктів видачі',
        paymentNote: 'Оплата при отриманні або на рахунок — реквізити надішле менеджер',
        acceptCashNote: 'Готівкою при самовивозі',
        acceptCashlessNote: 'Безготівковий розрахунок для СТО',
        acceptWarrantyTemplate: 'Гарантія {days} днів',
        acceptReturnNote: 'Обмін або повернення, якщо не підійшла',
      },
      // Payment (client 01.12): small parts (до 5 кг) — cash on delivery, no
      // prepayment; a bulky part in the cart → prepayment from 3000 ₴ or full
      // online payment (DEV_CONTEXT §5, src/lib/rules/bulky.ts). Amount lives here.
      payment: {
        cardOnline: true,
        cashOnDelivery: true,
        prepayment: {
          enabled: true,
          amount: 3000,
          conditionText: 'Передплата від 3000 грн або повна оплата',
        },
      },
      fop: { name: 'ФОП [ПІБ]', edrpou: '[ЄДРПОУ]', address: '[адреса]' },
      keycrmBaseUrl: '',
      quickView: {
        services: [
          'Відправка в день замовлення',
          'Обмін або повернення, якщо не підійшла',
          'Оплата при отриманні або на рахунок',
        ].join('\n'),
      },
      season: { current: 'none', manualOverride: false },
    },
  })
  log('settings updated')

  // ---------------------------------------------------------------- pages
  const statItems = [
    {
      eyebrow: 'ДОСВІД',
      value: '4+',
      text: 'Роки на ринку: самі купуємо, розбираємо і продаємо',
      accent: false,
    },
    {
      eyebrow: 'ЗАМОВЛЕННЯ',
      value: '5 000+',
      text: 'Відправлених деталей за рік по всій Україні',
      accent: true,
    },
    {
      eyebrow: 'МАРКИ',
      value: '17',
      text: 'Марок, основа — пікапи та позашляховики',
      accent: false,
    },
    {
      eyebrow: 'ПЕРЕВІРКА',
      value: '100 %',
      text: 'Кожна деталь перевірена на стенді або на авто, дефекти обведені',
      accent: true,
    },
  ]

  const home = [
    {
      blockType: 'hero',
      variant: 'b',
      heading: 'Б/в запчастини, які підійдуть з першого разу',
      subheading:
        'Фото реальної запчастини, перевірка перед продажем, відправка в день замовлення.',
      background: await media('uploads/hero2.jpg', 'Фон першого екрана'),
      tiles: [
        { value: '1 200+', caption: 'деталей', icon: 'tread' },
        { value: 'до 60 днів', caption: 'гарантії', icon: 'wrench' },
        { value: '4.8', caption: 'на Prom.ua', icon: 'star' },
        { value: 'Відправка', caption: 'сьогодні', icon: 'speed' },
      ],
    },
    { blockType: 'stats', heading: 'DLSAuto в цифрах', items: statItems },
    {
      blockType: 'modelsPicker',
      heading: 'Деталі для вашого авто',
      defaultBrand: brandId.get('Mitsubishi'),
    },
    {
      // «Гарячі пропозиції» banner slider (Р55, DLSAuto-Головна-B). Placeholder
      // cards (no images yet) — the client uploads real 1040×480 banners in the
      // admin. Titles/subtitles are facts from PROJECT_CONTEXT §1 only (no invented
      // promos, discounts or numbers, DEV_CONTEXT §10.8); links point to existing
      // catalog pages (never /search — stage 4).
      blockType: 'hotOffers',
      heading: 'Гарячі пропозиції',
      items: [
        {
          title: 'Пікапи та позашляховики',
          subtitle: 'Основа нашої розбірки',
          link: '/catalog?body=pickup',
        },
        {
          title: 'Двигуни та навісне',
          subtitle: 'Перевірені на стенді або на авто',
          link: '/catalog/dvyguny',
        },
        {
          title: 'Кузовні деталі',
          subtitle: 'З фото реальної деталі',
          link: '/catalog/kuzovni-detali',
        },
        {
          title: 'Підвіска та ходова',
          subtitle: 'Для пікапів і легкових',
          link: '/catalog/pidviska-ta-khodova',
        },
        { title: 'Шини та диски', subtitle: 'Підбір за розміром', link: '/catalog/shyny-ta-dysky' },
        {
          title: 'Відправка в день замовлення',
          subtitle: 'При підтвердженні до 15:00',
          link: '/catalog',
        },
      ],
    },
    {
      blockType: 'categoriesBlock',
      heading: 'Категорії запчастин',
      variant: 'a',
      // Bento order = the client's Р51 site order (Двигуни leads as the 2-wide card,
      // then the rest row by row). Mirrors the categories' `_order` (creation order).
      categories: [
        'dvyguny',
        'kuzovni-detali',
        'pidviska-ta-khodova',
        'navisni-agregaty',
        'kpp-ta-rozdatky',
        'palyvna-aparatura',
        'navisne-obladnannya',
        'shyny-ta-dysky',
        'inshe',
      ].map((s) => catId.get(s)),
      searchChips: [
        'Фара передня',
        'Бампер передній',
        'Капот',
        'Турбіна',
        'Стартер',
        'Генератор',
        'Радіатор',
        'Дзеркало',
        'Двері передні',
        'КПП',
      ].map((label) => ({ label })),
    },
    { blockType: 'newArrivals', heading: 'Нові надходження', limit: 15 },
    {
      blockType: 'whatElseWeDo',
      heading: 'Що ще ми робимо',
      text: 'Окрім продажу запчастин, ремонтуємо у власному сервісі — ставимо те, що самі зняли і перевірили. Викуповуємо авто після ДТП і на розбірку. Усе — в одному дворі в Запоріжжі.',
      wideImage: await media(
        'assets/contacts-gate.jpg',
        'Сіра брама з логотипом DLSAuto, вид з дороги',
        'about-gate.jpg',
      ),
      cards: [
        {
          title: 'Ремонт у власному сервісі',
          text: 'Діагностика, ходова, двигуни та агрегати. Ставимо деталі з нашої розборки',
          image: await media(
            'assets/service-sto.jpg',
            'Пікап на підйомнику в боксі',
            'svc-sto.jpg',
          ),
        },
        {
          title: 'Викуповуємо авто на розбірку',
          text: 'Биті, після ДТП, з несправним двигуном — оцінимо за фото за годину, заберемо самі по Запоріжжю та області',
          image: await media(
            'assets/service-razborka.jpg',
            'Биті авто в цеху на розбірці',
            'svc-razborka.jpg',
          ),
        },
      ],
    },
    {
      blockType: 'pickupsParts',
      heading: 'Запчастини на пікапи',
      subheading: 'Б/в оригінальні деталі на L200, Ranger та Navara',
      limit: 12,
      video: await media('uploads/puckup-truck1.mp4', 'Пікап на бездоріжжі', 'pickup-banner.mp4'),
    },
    {
      blockType: 'suvsParts',
      heading: 'Запчастини на позашляховики',
      subheading: 'Б/в оригінальні деталі на Pajero, X-Trail та Grand Cherokee',
      limit: 12,
      video: await media('uploads/suv.mp4', 'Позашляховик на бездоріжжі', 'suv-banner.mp4'),
    },
    {
      blockType: 'videoCheck',
      heading: 'Перевіряємо перед продажем',
      text: 'Знімаємо запуск двигунів, роботу агрегатів і стан деталей.',
      videos: [
        {
          video: await media('uploads/video1.mp4', 'Запуск двигуна на стенді', 'video1.mp4'),
          badge: 'Запуск двигуна',
          duration: '0:58',
        },
        {
          video: await media('uploads/video2.mp4', 'Тест АКПП на стенді', 'video2.mp4'),
          badge: 'Тест на стенді',
          duration: '0:42',
        },
        {
          video: await media(
            'uploads/video3.mp4',
            'Огляд фари з позначеними дефектами',
            'video3.mp4',
          ),
          badge: 'Огляд деталі',
          duration: '0:24',
        },
        {
          video: await media('uploads/video4.mp4', 'Перевірка стартера', 'video4.mp4'),
          badge: 'Тест на стенді',
          duration: '0:31',
        },
        {
          video: await media(
            'uploads/video5.mp4',
            'Огляд бампера з маркуванням дефектів',
            'video5.mp4',
          ),
          badge: 'Огляд деталі',
          duration: '0:19',
        },
      ],
    },
    { blockType: 'reviewsBlock', heading: 'Відгуки', limit: 8 },
    {
      blockType: 'faq',
      heading: 'Часті питання',
      subheading: 'Відповідаємо на те, що запитують перед замовленням',
      items: [
        {
          question: 'Як зрозуміти, що запчастина підійде на моє авто?',
          answer:
            'Оберіть марку й модель у пошуку — ми покажемо тільки ті деталі, що знято з такого ж авто. Якщо є сумніви, надішліть менеджеру фото вашої деталі та каталожний номер: перевіримо сумісність за TecDoc протягом кількох хвилин. Якщо деталь все ж не підійде — обміняємо або повернемо гроші.',
        },
        {
          question: 'Чи потрібна передплата?',
          answer:
            'Невеликі деталі (до 5 кг) надсилаємо без передплати — накладеним платежем або готівкою при самовивозі. Габаритні позиції (двигуни, КПП, мости, двері, капот, бампер тощо) відправляються окремим транспортом, тому для них — передплата від 3000 грн або повна оплата. Оплатити можна при отриманні або переказом на рахунок — реквізити надішле менеджер; усі деталі замовлення підтверджуємо письмово до оплати.',
        },
        {
          question: 'Яка гарантія на б/в запчастини?',
          answer:
            'Залежить від категорії: на більшість деталей — 14 днів на перевірку, на двигуни, КПП та агрегати — 30 днів, на відновлені запчастини — до 60 днів. Поверненню не підлягають частини кузова, що ріжуться під замовлення (чверті, частини бамперів тощо) — це вказано в картці такого товару.',
        },
        {
          question: 'У якому стані деталі? Чи побачу я дефекти заздалегідь?',
          answer:
            'Усі запчастини знято з авто, яке ми придбали й розібрали самі. Перед продажем деталь перевіряємо на стенді або на автомобілі, а всі дефекти позначаємо білим маркером, щоб вони були видні на фото. У картці — фото саме цієї деталі, не каталожна картинка. Відео перевірки й пробіг авто-донора надішле менеджер за запитом.',
        },
        {
          question: 'Як швидко відправите замовлення?',
          answer:
            'Замовлення, підтверджені до 15:00, відправляємо того ж дня Новою поштою або Delivery. Габаритні деталі — протягом 1–2 днів. Для СТО по Запоріжжю є доставка власним транспортом.',
        },
        {
          question: 'Чи можна забрати самовивозом і подивитися деталь перед покупкою?',
          answer:
            'Так, більшість клієнтів забирають замовлення самі. Ми за адресою Запоріжжя, Південне шосе, працюємо Пн–Сб 9:00–17:00. Напишіть або зателефонуйте перед приїздом — відкладемо деталь і підготуємо її до огляду.',
        },
      ],
    },
    {
      blockType: 'benefits',
      items: [
        {
          label: 'Відправка',
          badge: 'замовлення до 15:00',
          shipDay: true,
          icon: 'tread',
          note: 'Підтверджуємо замовлення дзвінком',
          tag: 'Пн–Сб 9–18',
          pairs: [
            { k: 'Перевізники', v: 'Нова пошта, Delivery' },
            { k: 'Габаритні', v: '1–2 дні' },
            { k: 'Самовивіз', v: 'Запоріжжя' },
          ],
        },
        {
          label: 'Оплата',
          badge: 'Зручно',
          value: PAYMENT_VALUE_UK,
          icon: 'card',
          note: 'Реквізити для переказу надсилає менеджер',
          tag: 'Безпечно',
          pairs: [
            { k: 'Готівкою', v: 'При отриманні або самовивозі' },
            { k: 'На рахунок', v: 'Переказ за реквізитами' },
            { k: 'Габаритні', v: 'Передплата або повна' },
          ],
        },
        {
          label: 'Гарантія',
          badge: 'до 60 днів',
          value: '14 / 30 / 60',
          icon: 'wrench',
          note: 'Не підійшла — обмін або повернення',
          tag: 'Гарантовано',
          pairs: [
            { k: 'Більшість деталей', v: '14 днів' },
            { k: 'Двигуни, КПП', v: '30 днів' },
            { k: 'Відновлені', v: '60 днів' },
          ],
        },
      ],
    },
  ]

  const teamWorkshop = await media(
    'assets/about-ceh.jpg',
    'Цех у Запоріжжі, Південне шосе',
    'about-team-ceh.jpg',
  )
  const teamP1 = await media(
    'assets/team-mechanic1.jpg',
    'Майстер біля двигуна на стенді',
    'team-p1.jpg',
  )
  const teamP2 = await media(
    'assets/team-mechanic2.jpg',
    'Майстер зі схрещеними руками в цеху',
    'team-p2.jpg',
  )
  const teamP3 = await media(
    'assets/team-mechanic3.jpg',
    'Майстер з ключем біля пікапа',
    'team-p3.jpg',
  )
  const gatePhoto = await media(
    'assets/contacts-gate.jpg',
    'Сіра брама з логотипом DLSAuto, вид з дороги',
    'about-gate.jpg',
  )
  const svcSto = await media('assets/service-sto.jpg', 'Пікап на підйомнику в боксі', 'svc-sto.jpg')
  const svcRazborka = await media(
    'assets/service-razborka.jpg',
    'Биті авто в цеху на розбірці',
    'svc-razborka.jpg',
  )
  const reviewHub = await media(
    'assets/part-hub.webp',
    'Фото з відгуку: маточина на столі',
    'review-hub.webp',
  )
  const reviewEngine = await media(
    'assets/part-pickup-hub.jpg',
    'Фото з відгуку: двигун на піддоні',
    'review-engine.jpg',
  )
  const reviewBumper = await media(
    'assets/part-hub.webp',
    'Фото з відгуку: бампер в упаковці',
    'review-bumper.webp',
  )

  const about = [
    {
      blockType: 'aboutHero',
      heading: 'Самі купуємо. Самі розбираємо.\nСамі відповідаємо.',
      text: 'DLSAuto — авторозбірка в Запоріжжі. Купуємо авто після ДТП, перевіряємо кожну деталь і фотографуємо її з усіма дефектами.',
    },
    { blockType: 'stats', heading: 'DLSAuto в цифрах', items: statItems },
    {
      blockType: 'partPath',
      heading: 'Від битого авто до вашої посилки',
      steps: [
        {
          title: 'Купуємо авто',
          text: 'Купуємо авто після ДТП цілком. Тому знаємо пробіг, рік і що саме з ним сталося.',
        },
        {
          title: 'Розбираємо',
          text: 'Розбираємо самі. Кожна деталь отримує свій номер і прив’язку до авто-донора.',
        },
        {
          title: 'Перевіряємо',
          text: 'Двигуни і коробки запускаємо на стенді, оптику та електрику перевіряємо на авто. Знімаємо відео.',
        },
        {
          title: 'Позначаємо дефекти',
          text: 'Кожну подряпину обводимо білим маркером перед фото. Ви бачите стан до оплати, а не після.',
        },
        {
          title: 'Публікуємо',
          text: 'Публікуємо з реальними фото, ціною та гарантією. Відео перевірки — в картці.',
        },
        {
          title: 'Відправляємо',
          text: 'Відправляємо в день замовлення Новою поштою або Delivery. По Запоріжжю — самовивіз або доставка в бокс СТО.',
        },
      ],
    },
    {
      blockType: 'whatElseWeDo',
      heading: 'Що ще ми робимо',
      text: 'Окрім продажу запчастин, ремонтуємо у власному сервісі — ставимо те, що самі зняли і перевірили. Викуповуємо авто після ДТП і на розбірку. Усе — в одному дворі в Запоріжжі.',
      wideImage: gatePhoto,
      cards: [
        {
          title: 'Ремонт у власному сервісі',
          text: 'Діагностика, ходова, двигуни та агрегати. Ставимо деталі з нашої розборки',
          image: svcSto,
        },
        {
          title: 'Викуповуємо авто на розбірку',
          text: 'Биті, після ДТП, з несправним двигуном — оцінимо за фото за годину, заберемо самі по Запоріжжю та області',
          image: svcRazborka,
        },
      ],
    },
    {
      blockType: 'team',
      heading: 'Хто розбирає ваше авто',
      lead: teamWorkshop,
      leadCaption: 'Запоріжжя, Південне шосе',
      members: [
        { photo: teamP1, name: 'Дмитро', role: 'Перевірка двигунів і КПП' },
        { photo: teamP2, name: 'Олена', role: 'Менеджер, підбір і сумісність' },
        { photo: teamP3, name: 'Андрій', role: 'Розбирання' },
        { photo: teamP1, name: 'Сергій', role: 'Фото і опис деталей' },
        { photo: teamP3, name: 'Ігор', role: 'Пакування і відправка' },
        { photo: teamP2, name: 'Максим', role: 'Приймання авто' },
      ],
    },
    { blockType: 'reviewsBlock', heading: 'Відгуки покупців', limit: 8 },
    {
      blockType: 'ctaText',
      heading: 'Зв’яжіться з нами',
      text: 'Питання щодо деталей, пропозиції про співпрацю або просто хочете уточнити наявність — напишіть, і ми відповімо протягом робочого дня',
      address: 'Запоріжжя, Південне шосе · Пн–Сб 9:00–17:00',
      buttonLabel: 'Написати нам',
      buttonLink: '/contacts',
      linkLabel: 'або зателефонувати: +380 98 640 13 57',
      linkHref: 'tel:+380986401357',
    },
  ]

  const policyDoc = doc([
    h2('Загальні положення'),
    para(
      'Ця Політика визначає, як ФОП [ПІБ] (далі — «DLSAuto», «ми») збирає, зберігає та використовує персональні дані користувачів сайту [домен]. Користуючись сайтом, ви погоджуєтесь із цією Політикою. Ми обробляємо дані відповідно до Закону України «Про захист персональних даних».',
    ),
    h2('Які дані ми збираємо'),
    para('При оформленні замовлення або заявки:'),
    ul([
      "ім'я;",
      'номер телефону;',
      'email;',
      'адреса доставки або відділення перевізника;',
      'VIN або дані авто, якщо ви їх вказали.',
    ]),
    para('Автоматично:'),
    ul(['IP-адреса;', 'тип пристрою і браузера;', 'сторінки, які ви відвідали;', 'дані cookie.']),
    para(
      'Обране та історія переглядів зберігаються у cookie вашого браузера і не передаються нам, поки ви не оформите замовлення.',
    ),
    h2('Для чого ми використовуємо дані'),
    ul([
      'Обробка і доставка замовлень;',
      "зв'язок для підтвердження замовлення та перевірки сумісності деталі;",
      "відповіді на запити з форм зворотного зв'язку;",
      'покращення роботи сайту;',
      'аналітика відвідуваності.',
    ]),
    para('Ми не надсилаємо рекламні розсилки без вашої згоди.'),
    h2('Кому ми передаємо дані'),
    ul([
      'Службам доставки («Нова пошта», Delivery) — для відправлення замовлення.',
      'Платіжним сервісам (monoPay) — для проведення оплати; дані картки ми не отримуємо і не зберігаємо.',
      'Сервісам аналітики (Google Analytics) — в знеособленому вигляді.',
    ]),
    para('Ми не продаємо персональні дані третім особам.'),
    h2('Cookie'),
    para(
      'Сайт використовує cookie для роботи кошика, обраного, збереження обраного авто та для аналітики. Ви можете вимкнути cookie в налаштуваннях браузера, але частина функцій сайту перестане працювати.',
    ),
    h2('Зберігання та захист'),
    para(
      "Дані замовлень зберігаються протягом строку, необхідного для виконання замовлення і гарантійних зобов'язань, та відповідно до вимог законодавства. Доступ до даних мають лише співробітники, яким це потрібно для роботи. Сайт працює через захищене з'єднання HTTPS.",
    ),
    h2('Ваші права'),
    para(
      'Ви маєте право знати, які ваші дані ми зберігаємо, вимагати їх виправлення або видалення, відкликати згоду на обробку.',
    ),
    para(
      'Для цього напишіть на [email] або зателефонуйте [телефон]. Відповідаємо протягом 30 днів.',
    ),
    h2('Зміни до Політики'),
    para(
      'Ми можемо оновлювати цю Політику. Актуальна версія завжди на цій сторінці, дата оновлення вказана вгорі.',
    ),
    h2('Контакти'),
    para('ФОП [ПІБ], [адреса], Запоріжжя.'),
    para('Email: [email]. Телефон: [телефон].'),
  ])

  const ofertaDoc = doc([
    h2('Загальні положення'),
    para(
      'Ця публічна оферта (далі — «Оферта») визначає умови продажу товарів на сайті [домен], власником якого є ФОП [ПІБ]. Оформлення замовлення означає повну та безумовну згоду покупця з умовами цієї Оферти. Текст Оферти — чернетка, що узгоджується.',
    ),
    h2('Предмет оферти'),
    para(
      'Продавець продає вживані автозапчастини з власної розбірки. Кожна деталь — в одному екземплярі; наявність і стан вказані в картці товару з реальними фото та позначеними дефектами.',
    ),
    h2('Ціна та оплата'),
    para(
      'Ціни вказані на сайті в гривнях. Оплата — при отриманні (накладений платіж або готівка при самовивозі) або переказом на рахунок за реквізитами, які надсилає менеджер. Для габаритних деталей — передплата або повна оплата після підтвердження замовлення. Мінімальна сума замовлення — 500 ₴.',
    ),
    h2('Доставка'),
    para(
      'Відправлення «Новою поштою» або Delivery в день замовлення при підтвердженні до 15:00 (Пн–Сб). Самовивіз — з пункту в Запоріжжі. Умови доставки габаритних деталей уточнюються менеджером.',
    ),
    h2('Повернення та обмін'),
    para(
      'Повернення та обмін — відповідно до законодавства України про захист прав споживачів. Не підлягають поверненню деталі, що були в експлуатації після продажу, та частини кузова, які різались. Умови — чернетка, уточнюються.',
    ),
    h2('Гарантія'),
    para(
      'Гарантія 14 днів на деталі, 30 днів на двигуни, КПП та агрегати, до 60 днів на відновлені. Гарантія діє за умови правильного встановлення на СТО.',
    ),
    h2('Відповідальність сторін'),
    para(
      'Продавець не несе відповідальності за неправильне встановлення деталі. Покупець відповідає за достовірність наданих даних авто для перевірки сумісності.',
    ),
    h2('Контакти та реквізити'),
    para('З питань замовлень: [телефон], [email].'),
  ])

  const PAGES: [string, string, unknown[]][] = [
    ['Головна', 'home', home],
    ['Про компанію', 'about', about],
    [
      'Контакти',
      'contacts',
      [
        {
          blockType: 'contactsBlock',
          heading: 'Контакти',
          intro: 'Пункт видачі — Запоріжжя.',
          showForm: true,
        },
      ],
    ],
    ['Публічна оферта', 'oferta', [{ blockType: 'richText', content: ofertaDoc }]],
    ['Політика конфіденційності', 'policy', [{ blockType: 'richText', content: policyDoc }]],
    [
      'Сторінку не знайдено',
      '404',
      [
        {
          blockType: 'ctaText',
          heading: '404',
          text: 'Такої сторінки немає.',
          buttonLabel: 'На головну',
          buttonLink: '/',
        },
      ],
    ],
  ]
  for (const [title, slug, layout] of PAGES) {
    await upsert('pages', { slug: { equals: slug } }, { title, slug, layout, published: true })
  }
  log(`pages: ${PAGES.length}`)

  // Home SEO (uk + ru) — drives "/" <title>/description + canonical/hreflang (§8).
  const homeDoc = (
    await payload.find({
      collection: 'pages',
      where: { slug: { equals: 'home' } },
      limit: 1,
      depth: 0,
    })
  ).docs[0]
  if (homeDoc) {
    await payload.update({
      collection: 'pages',
      id: homeDoc.id,
      data: {
        seoTitle: 'DLSAuto — вживані автозапчастини з власної розбірки',
        seoDescription:
          'Б/в запчастини на пікапи та позашляховики з власної авторозбірки — перевірені, з фото реальної деталі. Відправка в день замовлення. Запоріжжя.',
      },
    })
    await payload.update({
      collection: 'pages',
      id: homeDoc.id,
      locale: 'ru',
      data: {
        title: 'Главная',
        seoTitle: 'DLSAuto — б/у автозапчасти с собственной разборки',
        seoDescription:
          'Б/у запчасти на пикапы и внедорожники с собственной авторазборки — проверенные, с фото реальной детали. Отправка в день заказа. Запорожье.',
      },
    })

    // ru value of the «Оплата» benefits card (owner 05.12). The other ru block
    // texts stay empty → uk fallback. Written over the uk layout with its block
    // and row ids (read without fallback), else Payload treats the rows as new
    // and drops the uk locale (see CLAUDE.md, localized arrays).
    type BenefitsRow = { value?: string | null }
    type LayoutBlock = { blockType: string; items?: BenefitsRow[] }
    const ukLayout = ((await payload.findByID({ collection: 'pages', id: homeDoc.id, depth: 0 }))
      .layout ?? []) as LayoutBlock[]
    const ruLayout = ((
      await payload.findByID({
        collection: 'pages',
        id: homeDoc.id,
        depth: 0,
        locale: 'ru',
        fallbackLocale: false,
      })
    ).layout ?? []) as LayoutBlock[]
    const bi = ukLayout.findIndex((b) => b.blockType === 'benefits')
    const ii =
      bi < 0 ? -1 : (ukLayout[bi].items ?? []).findIndex((r) => r.value === PAYMENT_VALUE_UK)
    const ruRow = ii < 0 ? undefined : ruLayout[bi]?.items?.[ii]
    if (ruRow) {
      ruRow.value = 'Наложенный платёж / счёт'
      await payload.update({
        collection: 'pages',
        id: homeDoc.id,
        locale: 'ru',
        data: { layout: ruLayout as never },
      })
    }
  }

  // ------------------------------------------------------------- demo (reviews)
  // Sample testimonials tied to a demo product — dev/test only (--demo).
  if (includeDemo) {
    // ---------------------------------------------------------------- reviews
    // [author, rating, text, photo, date, productSku?]. A productSku ties the
    // review to one product so the product-page «Відгуки покупців» block has data
    // (DLS-3C-125 — the Toyota Hilux disks); the rest are site-wide (home block).
    const REVIEWS: [string, number, string, number | null, string, string?][] = [
      [
        'Олександр',
        5,
        'Замовляв фару на Ranger, переживав через стан — на фото маркером були позначені дві подряпини, у реалі так і є, нічого зайвого. Поставив, працює. Відправили в той же день.',
        reviewHub,
        '2026-09-28',
      ],
      [
        'Віталій, СТО «АвтоМайстер»',
        5,
        'СТО з Дніпра, беремо запчастини для клієнтів регулярно. Привозять самі, якщо деталь не підходить — міняють без питань. Це головне.',
        null,
        '2026-09-21',
      ],
      [
        'Андрій',
        4,
        'Двигун на Навару приїхав з відео запуску і пробігом донора. Один мінус — довго погоджували передплату, але це моя обережність, не їхня.',
        reviewEngine,
        '2026-09-14',
      ],
      [
        'Дмитро',
        5,
        'Шукав дзеркало на Grand Cherokee по всій Україні, тут було в наявності. Менеджер за 5 хвилин перевірив, чи підійде на мій рік.',
        null,
        '2026-09-09',
      ],
      [
        'Сергій',
        5,
        'Забирав самовивозом, показали деталь до оплати, дали оглянути. Нормальні люди, не перший раз вже.',
        null,
        '2026-09-02',
      ],
      [
        'Ігор',
        5,
        'Бампер прийшов у плівці, без нових пошкоджень. Ціна в півтора рази нижча за нову копію, стан кращий.',
        reviewBumper,
        '2026-08-27',
      ],
      // Product-linked (DLS-3C-125 — Toyota Hilux disks) so the product page block shows.
      [
        'Руслан',
        5,
        'Диски прийшли в описаному стані, без прихованих тріщин. Віддав на шиномонтаж — баланс тримають, биття немає. За ці гроші дуже добре.',
        null,
        '2026-10-02',
        'DLS-3C-125',
      ],
      [
        'Тарас',
        4,
        'Комплект дисків під мій розмір, резина ще жива. Одне колесо трохи брудніше за інші, але це дрібниця — відмив. Самовивозом забрав у Запоріжжі.',
        null,
        '2026-09-30',
        'DLS-3C-125',
      ],
      [
        'Богдан',
        5,
        'Питав про сумісність по телефону — підказали PCD і виліт, усе зійшлось. Прикрутив без перехідників. Дякую за консультацію.',
        null,
        '2026-09-25',
        'DLS-3C-125',
      ],
    ]
    // Resolve product skus referenced by reviews to ids once.
    const reviewSkus = [...new Set(REVIEWS.map((r) => r[5]).filter(Boolean))] as string[]
    const reviewProductId = new Map<string, number>()
    for (const sku of reviewSkus) {
      const found = await payload.find({
        collection: 'products',
        where: { sku: { equals: sku } },
        limit: 1,
        depth: 0,
      })
      if (found.docs[0]) reviewProductId.set(sku, found.docs[0].id)
    }
    await payload.delete({ collection: 'reviews', where: { id: { exists: true } } })
    for (const [author, rating, text, photo, date, productSku] of REVIEWS) {
      await upsert(
        'reviews',
        { author: { equals: author } },
        {
          author,
          rating,
          text,
          published: true,
          createdAt: `${date}T10:00:00.000Z`,
          ...(photo ? { photo } : {}),
          ...(productSku && reviewProductId.has(productSku)
            ? { product: reviewProductId.get(productSku) }
            : {}),
        },
      )
    }
    log(`reviews: ${REVIEWS.length}`)
  } // end demo (reviews)

  // ---------------------------------------------------------------- search synonyms
  // Р15: starter dictionary only — the rest arrives with the Prom import.
  const SYNONYMS: [string, string][] = [
    ['навара', 'Navara'],
    ['гур', 'насос ГПК'],
    ['приборка', 'панель приладів'],
  ]
  for (const [term, replacement] of SYNONYMS) {
    await upsert(
      'search-synonyms',
      { term: { equals: term } },
      { term, replacement, published: true },
    )
  }
  log(`search synonyms: ${SYNONYMS.length}`)

  // ---------------------------------------------------------------- vacancies
  // STAGE_VACANCIES: draft data — texts 1:1 from the export
  // (design_handoff_vacancies: DLSAuto-Вакансії / DLSAuto-Вакансія, README «Дані
  // вакансій»). Photos are the export's, already tracked in docs/design-export.
  // «Менеджер з продажу» has no description in the export — none here either.
  // uk only; ru falls back to uk until translated in the admin.
  await payload.updateGlobal({
    slug: 'vacanciesPage',
    data: {
      heading: 'Робота в DLSAuto',
      intro:
        'Шукаємо людей, які знаються на авто або хочуть цьому навчитися. Працюємо в Запоріжжі, розбираємо пікапи та позашляховики, маємо власне СТО.',
      heroImage: await media('assets/contacts-gate.jpg', 'Брама DLSAuto в Запоріжжі'),
      whyHeading: 'Чому з нами працюють',
      whyImage: await media('assets/about-ceh.jpg', 'Робочий момент у цеху DLSAuto'),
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
    },
  })
  const lines = (items: string[]) => items.join('\n')
  const VACANCIES = [
    {
      slug: 'menedzher-z-prodazhu',
      title: 'Менеджер з продажу',
      direction: 'Продажі',
      experience: 'від 1 року',
      sections: [],
    },
    {
      slug: 'avtorozbirnyk',
      title: 'Авторозбірник',
      direction: 'Розбірка',
      experience: 'бажано',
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
            'оплата за домовленістю, вчасно;',
            'обладнаний бокс та інструмент;',
            'постійний потік робіт.',
          ]),
        },
      ],
    },
  ]
  // Created in this order → `_order` follows it (orderable collection).
  for (const v of VACANCIES) {
    await upsert(
      'vacancies',
      { slug: { equals: v.slug } },
      {
        ...v,
        format: lines(['На місці', 'Повний день']),
        salary: 'за домовленістю',
        published: true,
      },
    )
  }
  log(`vacancies: ${VACANCIES.length}`)

  log('done')
  // Hooks cannot revalidateTag outside Next — ask the running web to drop its
  // cache (a restart does not: the data cache is on disk). Warns, never fails.
  await revalidateWebAfterScript('seed')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
