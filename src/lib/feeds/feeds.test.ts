import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { describe, expect, it } from 'vitest'

import {
  MODEL_PROM_GROUP,
  PORTAL_CATEGORY_BY_TYPE,
  PROM_GROUPS,
  promGroupFor,
  promPortalCategory,
  TYPE_PROM_GROUP,
} from '@/integrations/prom/feed-maps'
import { GROUP_MODEL } from '@/integrations/prom/model'
import type { Media, Product } from '@/payload-types'

import { googleFeed, inGoogleFeed, toGoogleItem } from './google'
import type { FeedContext } from './product'
import { inPromFeed, promFeed, toPromOffer } from './prom'
import { cdata, collapseSpaces, cutByWord, xmlEscape } from './xml'

const SITE = 'https://dls.example'
const ctx: FeedContext = { siteUrl: SITE, seo: null, cutoffHour: 15, defaultCity: 'Запоріжжя' }

const photo = (id: number, mime = 'image/jpeg'): Media =>
  ({ id, url: `/api/media/file/p-${id}.jpg`, mimeType: mime }) as Media

const brand = { id: 1, name: 'Ford', slug: 'ford' }
const ranger = { id: 10, name: 'Ranger', slug: 'ranger-2006', brand, yearFrom: 2006, yearTo: 2012 }

let nextId = 1
function product(over: Partial<Product> = {}): Product {
  const id = nextId++
  return {
    id,
    sku: `FR06-${String(id).padStart(4, '0')}`,
    name: 'Турбіна Ford Ranger 2006–2012 4943873',
    slug: 'turbina-ford-ranger',
    partType: { id: 5, name: 'Турбіна', slug: 'turbina' },
    category: { id: 3, name: 'Навісні агрегати', slug: 'navisni' },
    model: ranger,
    oem: [{ number: '4943873' }],
    conditionLabel: 'used',
    conditionText: '',
    photos: [photo(id * 10), photo(id * 10 + 1)],
    price: 5589,
    warrantyDays: 14,
    quantity: 1,
    inReserve: 0,
    status: 'in_stock',
    isOriginal: 'original',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...over,
  } as unknown as Product
}

const valid = (xml: string) => expect(XMLValidator.validate(xml)).toBe(true)
const parser = new XMLParser({ ignoreAttributes: false, cdataPropName: '#cdata' })

describe('xml helpers', () => {
  it('escapes the five entities and drops control chars', () => {
    expect(xmlEscape(`a&b<c>d"e'f\u0001`)).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f')
  })
  it('splits ]]> inside CDATA', () => {
    const x = `<d>${cdata('a]]>b')}</d>`
    valid(x)
    expect(parser.parse(x).d['#cdata']).toEqual(['a]]', '>b'])
  })
  it('collapses spaces and cuts by word', () => {
    expect(collapseSpaces('  a   b \n c ')).toBe('a b c')
    expect(cutByWord('Турбіна Ford Ranger 2006', 14)).toBe('Турбіна Ford')
    expect(cutByWord('abcdefghij', 4)).toBe('abcd')
    expect(cutByWord('short', 10)).toBe('short')
  })
})

describe('Google feed — composition', () => {
  const inStock = product()
  const reserved = product({ quantity: 0, inReserve: 1 })
  const sold = product({ status: 'sold' })
  const soldByQty = product({ quantity: 0, inReserve: 0 })
  const hidden = product({ status: 'hidden' })
  const noPhoto = product({ photos: [] })
  const videoOnly = product({ photos: [photo(999, 'video/mp4')] })
  const old = product({ promId: '2709167861' })

  it('in stock and reserved in; sold, hidden, without photo out; old (promId) in', () => {
    const inFeed = (p: Product) => inGoogleFeed(p, SITE)
    expect(inFeed(inStock)).toBe(true)
    expect(inFeed(reserved)).toBe(true)
    expect(inFeed(old)).toBe(true)
    expect(inFeed(sold)).toBe(false)
    expect(inFeed(soldByQty)).toBe(false)
    expect(inFeed(hidden)).toBe(false)
    expect(inFeed(noPhoto)).toBe(false)
    expect(inFeed(videoOnly)).toBe(false)
    const { count } = googleFeed(
      [inStock, reserved, sold, soldByQty, hidden, noPhoto, videoOnly, old],
      ctx,
    )
    expect(count).toBe(3)
  })

  it('reserved → out_of_stock', () => {
    expect(toGoogleItem(inStock, ctx).availability).toBe('in_stock')
    expect(toGoogleItem(reserved, ctx).availability).toBe('out_of_stock')
  })
})

describe('Google feed — values', () => {
  it('maps id, link, images, price, condition, product_type', () => {
    const p = product({ conditionLabel: 'new' })
    const item = toGoogleItem(p, ctx)
    expect(item.id).toBe(p.sku)
    expect(item.link).toBe(`${SITE}/product/turbina-ford-ranger-${p.sku}`)
    expect(item.images[0]).toBe(`${SITE}/api/media/file/p-${p.id * 10}.jpg`)
    expect(item.condition).toBe('new')
    expect(toGoogleItem(product(), ctx).condition).toBe('used')
    expect(item.productType).toBe('Навісні агрегати > Турбіна')
    expect(item.price).toBe(5589)
    expect(item.salePrice).toBeNull()
  })

  it('discount: price = «Стара ціна» of the site, sale_price = price', () => {
    const item = toGoogleItem(product({ price: 900, oldPrice: 1000, onSale: true }), ctx)
    expect(item.price).toBe(1000)
    expect(item.salePrice).toBe(900)
  })

  it('old price not above the price (KeyCRM raised it) — no discount, full price', () => {
    for (const p of [
      product({ price: 1000, oldPrice: 1000, onSale: false }),
      product({ price: 1200, oldPrice: 1000, onSale: false }),
    ]) {
      const item = toGoogleItem(p, ctx)
      expect(item.price).toBe(p.price)
      expect(item.salePrice).toBeNull()
    }
  })

  it('description = uk auto description without the dispatch sentence', () => {
    const d = toGoogleItem(product(), ctx).description
    expect(d).toContain('Турбіна для Ford Ranger 2006–2012.')
    expect(d).toContain('Оригінальний номер (OEM): 4943873.')
    expect(d).not.toMatch(/Відправляємо|відправка/)
  })

  it('brand and mpn only for original parts', () => {
    const orig = toGoogleItem(product(), ctx)
    expect(orig.brand).toBe('Ford')
    expect(orig.mpn).toBe('4943873')
    for (const isOriginal of ['analog', null] as const) {
      const item = toGoogleItem(product({ isOriginal }), ctx)
      expect(item.brand).toBeNull()
      expect(item.mpn).toBeNull()
    }
  })

  it('valid XML, escaped, g: namespace; brand/mpn tags absent for analogs', () => {
    const p = product({ name: 'Фара <ліва> & "права"' })
    const analog = product({ isOriginal: 'analog', oem: [] })
    const { xml } = googleFeed([p, analog], ctx)
    valid(xml)
    expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"')
    expect(xml).toContain('<g:title>Фара &lt;ліва&gt; &amp; &quot;права&quot;</g:title>')
    const items = parser.parse(xml).rss.channel.item
    expect(items).toHaveLength(2)
    expect(items[0]['g:brand']).toBe('Ford')
    expect(items[0]['g:price']).toBe('5589.00 UAH')
    expect(items[1]['g:brand']).toBeUndefined()
    expect(items[1]['g:mpn']).toBeUndefined()
  })
})

describe('Prom feed — composition', () => {
  const since = new Date('2026-12-05T00:00:00.000Z')
  const fresh = product({ promId: null })
  const before = product({ promId: null, createdAt: '2026-12-01T00:00:00.000Z' })
  const old = product({ promId: '2709167861' })
  const hidden = product({ promId: null, status: 'hidden' })
  const sold = product({ promId: null, status: 'sold' })
  const soldByQty = product({ promId: null, quantity: 0 })
  const reserved = product({ promId: null, quantity: 0, inReserve: 1 })
  const noPhoto = product({ promId: null, photos: [] })

  it('only new (no promId, created on/after «нові з»); hidden and photo-less out; sold/reserved in', () => {
    const inFeed = (p: Product, d: Date | null = since) => inPromFeed(p, d, SITE)
    expect(inFeed(fresh)).toBe(true)
    expect(inFeed(before)).toBe(false)
    expect(inFeed(before, null)).toBe(true)
    expect(inFeed(old)).toBe(false)
    expect(inFeed(hidden)).toBe(false)
    expect(inFeed(noPhoto)).toBe(false)
    expect(inFeed(sold)).toBe(true)
    expect(inFeed(soldByQty)).toBe(true)
    expect(inFeed(reserved)).toBe(true)
  })

  it('available / quantity_in_stock from availability()', () => {
    expect(toPromOffer({ ...fresh, quantity: 2 }, fresh, ctx)).toMatchObject({
      available: true,
      quantity: 2,
    })
    for (const p of [sold, soldByQty, reserved]) {
      expect(toPromOffer(p, p, ctx)).toMatchObject({ available: false, quantity: 0 })
    }
  })

  it('document: counts, available="false" for sold / reserved, valid XML', () => {
    const all = [fresh, before, old, hidden, sold, reserved, noPhoto]
    const { xml, count } = promFeed(all, new Map(), { uk: ctx, ru: ctx }, { newSince: since })
    valid(xml)
    expect(count).toBe(3)
    const offers = parser.parse(xml).yml_catalog.shop.offers.offer
    const byId = new Map(offers.map((o: Record<string, unknown>) => [o['@_id'], o]))
    expect((byId.get(fresh.sku) as Record<string, unknown>)['@_available']).toBe('true')
    expect((byId.get(sold.sku) as Record<string, unknown>)['@_available']).toBe('false')
    expect((byId.get(reserved.sku) as Record<string, unknown>)['@_available']).toBe('false')
  })
})

describe('Prom feed — values', () => {
  it('names: ru / uk, spaces collapsed, cut by word to 110 / 130', () => {
    const long = 'Слово '.repeat(30)
    const uk = product({ promId: null, name: `Турбіна  Ford   Ranger ${long}` })
    const ru = { ...uk, name: `Турбина  Ford Ranger ${long}` }
    const { xml } = promFeed([uk], new Map([[uk.id, ru]]), { uk: ctx, ru: ctx }, { newSince: null })
    const offer = parser.parse(xml).yml_catalog.shop.offers.offer
    expect(offer.name.startsWith('Турбина Ford Ranger Слово')).toBe(true)
    expect(offer.name.length).toBeLessThanOrEqual(110)
    expect(offer.name_ua.startsWith('Турбіна Ford Ranger Слово')).toBe(true)
    expect(offer.name_ua.length).toBeLessThanOrEqual(130)
    expect(offer.name_ua.endsWith('Слово')).toBe(true)
  })

  it('description = «Опис» of the page (auto → condition text → manual) in CDATA, ru = uk template with ru words', () => {
    const p = product({
      promId: null,
      conditionText: 'Подряпина на кришці',
      showDescription: true,
      description: {
        root: {
          type: 'root',
          version: 1,
          direction: null,
          format: '',
          indent: 0,
          children: [
            {
              type: 'paragraph',
              version: 1,
              direction: null,
              format: '',
              indent: 0,
              textFormat: 0,
              children: [
                {
                  type: 'text',
                  version: 1,
                  text: 'Ручний опис',
                  format: 0,
                  detail: 0,
                  mode: 'normal',
                  style: '',
                },
              ],
            },
          ],
        },
      },
    } as Partial<Product>)
    const offer = toPromOffer(p, p, ctx)
    expect(offer.descriptionUa).toMatch(/^<p>Турбіна для Ford Ranger/)
    expect(offer.descriptionUa).toContain('<p>Подряпина на кришці</p>')
    expect(offer.descriptionUa).toContain('<p>Ручний опис</p>')
    expect(offer.descriptionUa).toContain('Відправляємо')
    expect(offer.descriptionUa).toContain('Стан: Б/в.')
    expect(offer.descriptionUa).toContain('Гарантія: 14 днів.')
    // ru description: the ru template falls back to uk, but the words the code
    // puts in follow the language (STAGE_RU_5B) — «Б/у», «дней».
    expect(offer.description).toBe(
      offer.descriptionUa.replace('Стан: Б/в.', 'Стан: Б/у.').replace('14 днів.', '14 дней.'),
    )
    const { xml } = promFeed([p], new Map(), { uk: ctx, ru: ctx }, { newSince: null })
    expect(xml).toContain('<description><![CDATA[<p>Турбіна для')
    expect(xml).toContain('<description_ua><![CDATA[<p>')
  })

  it('manual description hidden when the product does not opt in', () => {
    const p = product({ promId: null, showDescription: false })
    expect(toPromOffer(p, p, ctx).descriptionUa).not.toContain('Ручний')
  })

  it('sold part takes the sold template (no warranty / dispatch)', () => {
    const p = product({ promId: null, status: 'sold' })
    const d = toPromOffer(p, p, ctx).descriptionUa
    expect(d).not.toContain('Гарантія')
    expect(d).not.toContain('Відправляємо')
  })

  it('price / oldprice / pictures / mpn / regions / keywords / params', () => {
    const photos = Array.from({ length: 12 }, (_, i) => photo(500 + i))
    const p = product({
      promId: null,
      price: 900,
      oldPrice: 1000,
      onSale: true,
      photos: [...photos, photo(600, 'video/mp4')],
      searchKeywords: 'турбіна форд, ranger турбіна',
      specValues: [{ label: 'Тип', value: 'Литий' }],
      specs: [
        { label: 'Стан', value: 'б/в' },
        { label: 'Тип техніки', value: 'Легковий автомобіль' },
      ],
      pickupPoint: { id: 1, name: 'Київ' },
    } as Partial<Product>)
    const ru = { ...p, searchKeywords: 'турбина форд' }
    const { xml } = promFeed([p], new Map([[p.id, ru]]), { uk: ctx, ru: ctx }, { newSince: null })
    valid(xml)
    const o = parser.parse(xml).yml_catalog.shop.offers.offer
    expect(o['@_id']).toBe(p.sku)
    expect(o.vendorCode).toBe(p.sku)
    expect(o['@_selling_type']).toBe('r')
    expect(o.price).toBe(900)
    expect(o.oldprice).toBe(1000)
    expect(o.currencyId).toBe('UAH')
    expect(o.picture).toHaveLength(10)
    expect(o.picture[0]).toBe(`${SITE}/api/media/file/p-500.jpg`)
    expect(o.mpn).toBe(4943873)
    expect(o.regions.region).toBe('Київ')
    expect(o.keywords).toBe('турбина форд')
    expect(o.keywords_ua).toBe('турбіна форд, ranger турбіна')
    const params = (o.param as Record<string, string>[]).map((x) => [x['@_name'], x['#text']])
    expect(params).toEqual([
      ['Стан', 'Б/в'],
      ['Тип', 'Литий'],
      ['Тип техніки', 'Легковий автомобіль'],
    ])
  })

  it('region falls back to the default pickup point; mpn absent without OEM', () => {
    const p = product({ promId: null, oem: [] })
    const o = toPromOffer(p, p, ctx)
    expect(o.region).toBe('Запоріжжя')
    expect(o.mpn).toBeNull()
    const { xml } = promFeed([p], new Map(), { uk: ctx, ru: ctx }, { newSince: null })
    expect(xml).not.toContain('<mpn>')
  })

  it('escapes names and params; categories: only existing groups in use, each once', () => {
    const a = product({ promId: null, name: 'A & <B>' })
    const b = product({
      promId: null,
      model: { id: 99, name: 'X', slug: 'unknown-model' },
    } as Partial<Product>)
    const c = product({ promId: null })
    const engine = product({
      promId: null,
      partType: { id: 11, name: 'Двигун у зборі', slug: 'dvyhun-u-zbori' },
    } as Partial<Product>)
    const hiddenNoGroup = product({
      promId: null,
      status: 'hidden',
      model: { id: 97, name: 'Y', slug: 'unknown-model' },
    } as Partial<Product>)
    const { xml, count, noGroup } = promFeed(
      [a, b, c, engine, hiddenNoGroup],
      new Map(),
      { uk: ctx, ru: ctx },
      { newSince: null },
    )
    valid(xml)
    expect(count).toBe(3) // b has no group — out of the file
    expect(noGroup).toEqual([b.sku]) // listed on «Фіди»; hidden is out for its own reason
    expect(xml).toContain('<name_ua>A &amp; &lt;B&gt;</name_ua>')
    expect(xml).not.toContain(b.sku)
    const cats = parser.parse(xml).yml_catalog.shop.categories.category
    expect(cats.map((c: Record<string, unknown>) => [String(c['@_id']), c['#text']])).toEqual([
      ['145787767', 'Ford ranger / Mazda BT-50 06-12p'],
      ['158863785', 'Двигуни'],
    ])
    const ids = cats.map((c: Record<string, unknown>) => String(c['@_id']))
    for (const id of ids) expect(PROM_GROUPS[id]).toBeDefined()
    expect(xml).not.toContain('145678649') // «Корневая группа» is never named
  })
})

describe('Prom groups and rubrics', () => {
  it('group by model: twins share the group; no group / no model → none', () => {
    expect(promGroupFor('turbina', 'ranger-2006')?.id).toBe('145787767')
    expect(promGroupFor(null, 'bt-50-2006')?.id).toBe('145787767')
    expect(promGroupFor('turbina', 'navara-d40-2005')?.id).toBe('145801395')
    expect(promGroupFor('turbina', 'pathfinder-r51-2005')?.id).toBe('145801395')
    expect(promGroupFor('turbina', 'x-trail-t31-2007')?.id).toBe('151812416')
    for (const m of ['307-2001', 'caddy-ii-1995', 'navara-d22-1997', 'tucson-i-2004']) {
      expect(promGroupFor('fara', m)).toBeNull()
    }
    expect(promGroupFor('turbina', null)).toBeNull()
    expect(promGroupFor(null, null)).toBeNull()
  })

  it('group by part type wins over the model (5 type groups, owner 18.12)', () => {
    const cases: [string, string, string][] = [
      ['dvyhun-u-zbori', '158863785', 'Двигуни'],
      ['akpp', '158862808', 'АКПП/МКПП'],
      ['mkpp', '158862808', 'АКПП/МКПП'],
      ['mist-u-zbori', '158866741', 'Мосты,Редукторы'],
      ['reduktor-dyferentsial', '158866741', 'Мосты,Редукторы'],
      ['pnvt', '158980890', 'ТНВД и Форсунки'],
      ['forsunka', '158980890', 'ТНВД и Форсунки'],
      ['dysky', '146204421', 'Диски и резина'],
      ['shyny', '146204421', 'Диски и резина'],
    ]
    for (const [type, id, name] of cases) {
      expect(promGroupFor(type, 'ranger-2006')).toEqual({ id, name })
      expect(promGroupFor(type, null)).toEqual({ id, name }) // no model needed
      expect(promGroupFor(type, 'caddy-ii-1995')).toEqual({ id, name }) // model without group
    }
    expect(Object.keys(TYPE_PROM_GROUP)).toHaveLength(cases.length)
    // disputed types stay with the model group
    for (const t of ['blok-tsylindriv-hbts', 'rozdatka', 'palyvna-reika-rozpodilnyk']) {
      expect(promGroupFor(t, 'ranger-2006')?.id).toBe('145787767')
    }
  })

  it('a part without a group is not in the file', () => {
    const lost = product({
      promId: null,
      model: { id: 98, name: 'Caddy', slug: 'caddy-ii-1995' },
    } as Partial<Product>)
    const wheel = product({
      promId: null,
      model: null,
      partType: { id: 12, name: 'Диски', slug: 'dysky' },
    } as Partial<Product>)
    expect(inPromFeed(lost, null, SITE)).toBe(false)
    expect(inPromFeed(wheel, null, SITE)).toBe(true)
    expect(toPromOffer(wheel, wheel, ctx).categoryId).toBe('146204421')
  })

  it('every model group of the import table (Р60) has a group number', () => {
    for (const [group, slugs] of Object.entries(GROUP_MODEL)) {
      expect(Object.values(PROM_GROUPS)).toContain(group)
      for (const s of slugs) expect(MODEL_PROM_GROUP[s]).toBeDefined()
    }
  })

  it('offer categoryId follows the model (alsoFits when no own model)', () => {
    const wheels = product({
      promId: null,
      model: null,
      alsoFits: [{ id: 7, name: 'Hilux', slug: 'hilux-vii-2005' }],
    } as Partial<Product>)
    expect(toPromOffer(wheels, wheels, ctx).categoryId).toBe('145820601')
  })

  it('rubric by part type (§1.5 «Пропозиція»), axle by position', () => {
    expect(promPortalCategory('turbina', null)).toBe('341524')
    expect(promPortalCategory('egr-klapan-radiator', null)).toBe('12021513')
    expect(promPortalCategory('kulisa-selektor', null)).toBe('341564')
    expect(promPortalCategory('mist-u-zbori', 'front')).toBe('341570')
    expect(promPortalCategory('mist-u-zbori', 'rear')).toBe('341572')
    expect(promPortalCategory('unknown-type', null)).toBeNull()
    expect(Object.keys(PORTAL_CATEGORY_BY_TYPE)).toHaveLength(106)
    const axle = product({
      promId: null,
      partType: { id: 9, name: 'Міст у зборі', slug: 'mist-u-zbori' },
      position: 'front',
    } as Partial<Product>)
    expect(toPromOffer(axle, axle, ctx).portalCategoryId).toBe('341570')
  })
})
