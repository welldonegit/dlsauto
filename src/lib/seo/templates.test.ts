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
    const m = productMeta(null, product(), { sold: false })
    expect(m.title).toContain('Фара')
    expect(m.description).toContain('OEM 26060-EB70A')
    expect(m.description).toMatch(/3[\s ]?200 ₴/)
    expect(m.description).toContain('Запоріжжя')
    expect(m.title.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(m.description.length).toBeLessThanOrEqual(DESC_MAX)
  })

  it('sold product uses the sold template', () => {
    const m = productMeta(null, product({ status: 'sold' }), { sold: true })
    expect(m.title).toContain('продано')
    expect(m.description).toContain('продано')
  })

  it('product title always carries the full sku, even when the name is long', () => {
    const longName = 'Двері передні ліві Nissan NAVARA D40 / Pathfinder R51 2005-2015 2.5D комплект'
    const a = productMeta(null, product({ name: longName, sku: 'PROM-3127371602' }), {
      sold: false,
    })
    const b = productMeta(null, product({ name: longName, sku: 'PROM-3129571733' }), {
      sold: false,
    })
    expect(a.title).toContain('PROM-3127371602')
    expect(a.title.length).toBeLessThanOrEqual(TITLE_MAX)
    // Same name, different unit → distinct titles (the dedup guarantee).
    expect(a.title).not.toBe(b.title)
  })

  it('description drops the position placeholder and a dangling preposition', () => {
    // No position and no model (e.g. universal wheels): "{partType} на ." must
    // not leave a stray "—" or a hanging "на".
    const m = productMeta(null, product({ position: null, model: undefined, oem: [] }), {
      sold: false,
    })
    expect(m.description).not.toContain('—')
    expect(m.description).not.toMatch(/\sна[.,;]/)
    // partType leads, immediately followed by a period (no empty "{position} на {brand}").
    expect(m.description).toMatch(/^Фара\./)
  })

  it('product without OEM drops the OEM phrase cleanly', () => {
    const m = productMeta(null, product({ oem: [] }), { sold: false })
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
