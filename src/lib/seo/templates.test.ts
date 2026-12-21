import { describe, expect, it } from 'vitest'

import type { Brand, Category, Model, Product } from '@/payload-types'

import {
  brandMeta,
  categoryMeta,
  clamp,
  DESC_MAX,
  modelMeta,
  pageMeta,
  productImageAlt,
  productMeta,
  render,
  TITLE_MAX,
} from './templates'

describe('render', () => {
  it('substitutes tokens', () => {
    expect(render('{a} — {b}', { a: 'X', b: 'Y' })).toBe('X — Y')
  })

  it('drops empty tokens and tidies dangling separators', () => {
    expect(
      render('{brand} {model} {years} б/в', { brand: 'Nissan', model: 'Navara', years: '' }),
    ).toBe('Nissan Navara б/в')
    expect(render('{brand} {model} {years} б/в', { brand: 'Nissan', model: '', years: '' })).toBe(
      'Nissan б/в',
    )
  })

  it('removes empty «quotes» and double dashes', () => {
    expect(render('Деталі «{category}» — {x}', { category: '', x: 'тут' })).toBe('Деталі — тут')
    expect(render('{a} — {b} — {c}', { a: 'A', b: '', c: 'C' })).toBe('A — C')
  })

  it('collapses dropped sentences', () => {
    expect(render('{name}. {oem} {price}. Фото.', { name: 'Фара', oem: '', price: '' })).toBe(
      'Фара. Фото.',
    )
  })

  it('picks the first ` | ` variant whose tokens all resolve, else the last', () => {
    const t = '{a} {b}. | {a}. | {c}. Хвіст.'
    expect(render(t, { a: 'A', b: 'B', c: 'C' })).toBe('A B. Хвіст.')
    expect(render(t, { a: 'A', b: '', c: 'C' })).toBe('A. Хвіст.')
    expect(render(t, { a: '', b: '', c: 'C' })).toBe('C. Хвіст.')
    expect(render(t, { a: '', b: '', c: '' })).toBe('Хвіст.')
  })

  it('collapses the ", ," an empty token leaves between commas', () => {
    expect(render('{a}, {b}, {c}.', { a: 'A', b: '', c: 'C' })).toBe('A, C.')
  })

  it('strips a leading separator left by a missing lead token', () => {
    expect(render('{position} {brand}', { position: '', brand: 'BMW' })).toBe('BMW')
  })
})

describe('clamp', () => {
  it('keeps short strings', () => {
    expect(clamp('short', 60)).toBe('short')
  })

  it('cuts on a word boundary with an ellipsis and never exceeds max', () => {
    const s = 'Фара передня ліва Nissan Navara D40 2005–2015 оригінал у відмінному стані'
    const out = clamp(s, TITLE_MAX)
    expect(out.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(out.endsWith('…')).toBe(true)
    expect(out).not.toMatch(/\s…$/) // no trailing space before ellipsis
    // did not cut mid-word: the char before the ellipsis is a letter/digit
    expect(out.at(-2)).toMatch(/[\p{L}\p{N}]/u)
  })
})

const brand = (over: Partial<Brand> = {}): Brand => ({ id: 1, name: 'Nissan', ...over }) as Brand
const model = (over: Partial<Model> = {}): Model =>
  ({ id: 1, name: 'Navara', brand: brand(), yearFrom: 2005, yearTo: 2015, ...over }) as Model

const product = (over: Partial<Product> = {}): Product =>
  ({
    id: 1,
    name: 'Фара передня ліва Nissan Navara',
    sku: 'ABC-1',
    price: 3200,
    conditionLabel: 'used_checked',
    position: 'front-left',
    partType: { id: 1, name: 'Фара' },
    model: model(),
    oem: [{ number: '26060-EB70A' }],
    pickupPoint: { id: 1, name: 'Запоріжжя' },
    ...over,
  }) as unknown as Product

describe('builders', () => {
  it('category falls back to the template and respects a manual seoTitle', () => {
    const cat = { id: 1, name: 'Оптика', slug: 'optika' } as Category
    const m = categoryMeta(null, cat, '12 деталей')
    expect(m.title).toContain('Оптика')
    expect(m.description).toContain('12 деталей')

    const manual = categoryMeta(
      null,
      { ...cat, seoTitle: 'Кастомний заголовок' } as Category,
      '12 деталей',
    )
    expect(manual.title).toBe('Кастомний заголовок')
  })

  it('brand/model compose name + years', () => {
    expect(brandMeta(null, brand(), '85 деталей').title).toContain('Nissan')
    const mm = modelMeta(null, brand(), model(), '85 деталей')
    expect(mm.title).toContain('Navara')
    expect(mm.title).toContain('2005')
  })

  it('in-stock product carries type, model, price and city in the description', () => {
    const m = productMeta(null, product(), { sold: false, locale: 'uk' })
    expect(m.title).toContain('Фара')
    expect(m.description).toContain('OEM 26060-EB70A')
    expect(m.description).toMatch(/3[\s ]?200 ₴/)
    expect(m.description).toContain('Запоріжжя')
    expect(m.title.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(m.description.length).toBeLessThanOrEqual(DESC_MAX)
  })

  it('sold product uses the sold template', () => {
    const m = productMeta(null, product({ status: 'sold' }), { sold: true, locale: 'uk' })
    expect(m.title).toContain('продано')
    expect(m.description).toContain('продано')
  })

  it('product title always carries the full sku, even when the name is long', () => {
    const longName = 'Двері передні ліві Nissan NAVARA D40 / Pathfinder R51 2005-2015 2.5D комплект'
    const a = productMeta(null, product({ name: longName, sku: 'PROM-3127371602' }), {
      sold: false,
      locale: 'uk',
    })
    const b = productMeta(null, product({ name: longName, sku: 'PROM-3129571733' }), {
      sold: false,
      locale: 'uk',
    })
    expect(a.title).toContain('PROM-3127371602')
    expect(a.title.length).toBeLessThanOrEqual(TITLE_MAX)
    // Same name, different unit → distinct titles (the dedup guarantee).
    expect(a.title).not.toBe(b.title)
  })

  it('description without a model leads with the name, not a bare part type (SEO C1)', () => {
    // No position and no model (e.g. universal wheels): the old template
    // collapsed to "Диски. Б/в. …" for every such part.
    const m = productMeta(
      null,
      product({
        name: 'Диски r16 6x139.7 Toyota Hilux',
        sku: 'TD-0006',
        position: null,
        model: undefined,
        oem: [],
      }),
      { sold: false, locale: 'uk' },
    )
    expect(m.description).toMatch(/^Диски r16 6x139\.7 Toyota Hilux, артикул TD-0006\. Б\/в/)
    expect(m.description).not.toMatch(/\sна[.,;]/)
  })

  it('description falls back to the variant without position, keeping the model', () => {
    const m = productMeta(null, product({ position: null }), { sold: false, locale: 'uk' })
    expect(m.description).toMatch(/^Фара на Nissan Navara 2005–2015, артикул ABC-1\./)
  })

  it('identical units differ only by sku — their descriptions still differ (SEO C1)', () => {
    const a = productMeta(null, product({ sku: 'ND40-0038' }), { sold: false, locale: 'uk' })
    const b = productMeta(null, product({ sku: 'ND40-0122' }), { sold: false, locale: 'uk' })
    expect(a.description).not.toBe(b.description)
    expect(a.description).toContain('артикул ND40-0038')
    const sa = productMeta(null, product({ sku: 'FR98-0054' }), { sold: true, locale: 'uk' })
    const sb = productMeta(null, product({ sku: 'FR98-0106' }), { sold: true, locale: 'uk' })
    expect(sa.description).not.toBe(sb.description)
  })

  it('the longest name and sku still fit with the sku; the tail is what gets cut', () => {
    const name = 'Ш'.repeat(115) // longest product name in the catalog (15.12)
    for (const over of [{ model: undefined }, {}] as Partial<Product>[]) {
      for (const sold of [false, true]) {
        const m = productMeta(null, product({ name, sku: 'PROM-31273716', ...over }), {
          sold,
          locale: 'uk',
        })
        expect(m.description.length).toBeLessThanOrEqual(DESC_MAX)
        expect(m.description).toContain('PROM-31273716')
      }
    }
    const long = productMeta(
      null,
      product({ partType: { id: 1, name: 'Склоочисник (трапеція, моторчик)' } as never }),
      { sold: false, locale: 'uk' },
    )
    expect(long.description).toContain('артикул ABC-1')
    expect(long.description.endsWith('…')).toBe(true)
  })

  it('product without OEM drops the OEM phrase cleanly', () => {
    const m = productMeta(null, product({ oem: [] }), { sold: false, locale: 'uk' })
    expect(m.description).not.toContain('OEM')
    expect(m.description).not.toContain('..')
  })

  it('a global override template wins over the code default', () => {
    const m = brandMeta({ brandTitle: '{brand} запчастини дешево' }, brand(), '1 деталь')
    expect(m.title).toBe('Nissan запчастини дешево')
  })

  it('page builder uses the manual title when present', () => {
    expect(pageMeta(null, { title: 'Про компанію' }).title).toBe('Про компанію — DLSAuto')
    expect(pageMeta(null, { title: 'X', seoTitle: 'Готовий' }).title).toBe('Готовий')
  })

  it('image alt composes type + brand + model', () => {
    expect(productImageAlt(product())).toBe('Фара Nissan Navara')
    expect(
      productImageAlt({
        ...product(),
        partType: null,
        model: null,
        name: 'Деталь',
      } as unknown as Product),
    ).toBe('Деталь')
  })
})
