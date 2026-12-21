import { describe, expect, it } from 'vitest'

import {
  buildProductAutoDescVars,
  productAutoDescription,
  renderAutoDescription,
  richTextToText,
  AUTO_DESC_DEFAULT,
} from './auto-description'
import type { Product } from '@/payload-types'

const UK = { locale: 'uk' } as const

describe('renderAutoDescription', () => {
  it('drops a line when any of its tokens is empty', () => {
    const out = renderAutoDescription('Розташування: {position}.\nАртикул: {sku}.', {
      position: '',
      sku: 'FR06-0002',
    })
    expect(out).toBe('Артикул: FR06-0002.')
  })

  it('keeps a line when every token resolves', () => {
    const out = renderAutoDescription('Розташування: {position}.', { position: 'ліва' })
    expect(out).toBe('Розташування: ліва.')
  })

  it('takes the first ` | ` variant whose tokens all resolve', () => {
    const tmpl = '{partType} для {car}. | {partType}.'
    expect(renderAutoDescription(tmpl, { partType: 'Рейка рульова', car: 'Ford Ranger' })).toBe(
      'Рейка рульова для Ford Ranger.',
    )
    expect(renderAutoDescription(tmpl, { partType: 'Рейка рульова', car: '' })).toBe(
      'Рейка рульова.',
    )
  })

  it('joins surviving lines into a single paragraph', () => {
    const out = renderAutoDescription('{partType}.\nСтан: {condition}.\nАртикул: {sku}.', {
      partType: 'Фара',
      condition: 'Б/в, перевірений',
      sku: 'FR06-0002',
    })
    expect(out).toBe('Фара. Стан: Б/в, перевірений. Артикул: FR06-0002.')
  })
})

/** Minimal product with just the fields the var builder reads. */
const product = (over: Partial<Product>): Product =>
  ({
    sku: 'FR06-0002',
    conditionLabel: 'used',
    warrantyDays: 14,
    ...over,
  }) as Product

describe('buildProductAutoDescVars', () => {
  it('warranty uses the correct word form; 0 → empty', () => {
    expect(buildProductAutoDescVars(product({ warrantyDays: 14 }), UK).warranty).toBe('14 днів')
    expect(buildProductAutoDescVars(product({ warrantyDays: 1 }), UK).warranty).toBe('1 день')
    expect(buildProductAutoDescVars(product({ warrantyDays: 3 }), UK).warranty).toBe('3 дні')
    expect(buildProductAutoDescVars(product({ warrantyDays: 0 }), UK).warranty).toBe('')
  })

  it('shipTime formats the cutoff hour as HH:00; absent → empty', () => {
    expect(buildProductAutoDescVars(product({}), { ...UK, cutoffHour: 15 }).shipTime).toBe('15:00')
    expect(buildProductAutoDescVars(product({}), UK).shipTime).toBe('')
  })

  it('oem = first number only, no cross numbers', () => {
    const vars = buildProductAutoDescVars(
      product({ oem: [{ number: 'A1' }, { number: 'A2' }] } as Partial<Product>),
      UK,
    )
    expect(vars.oem).toBe('A1')
  })

  it('specs joins filled category values as «назва: значення»', () => {
    const vars = buildProductAutoDescVars(
      product({
        specValues: [
          { label: 'Діаметр', value: '16' },
          { label: '', value: 'x' },
        ],
      } as Partial<Product>),
      UK,
    )
    expect(vars.specs).toBe('Діаметр: 16')
  })
})

describe('productAutoDescription', () => {
  it('sold template drops warranty / warehouse / dispatch sentences', () => {
    const p = product({
      conditionLabel: 'used',
      warrantyDays: 14,
      pickupPoint: { name: 'Запоріжжя' } as never,
    })
    const inStock = productAutoDescription(null, p, { sold: false, locale: 'uk', cutoffHour: 15 })
    const sold = productAutoDescription(null, p, { sold: true, locale: 'uk', cutoffHour: 15 })
    expect(inStock).toContain('Гарантія: 14 днів.')
    expect(inStock).toContain('Деталь на складі: Запоріжжя.')
    expect(inStock).toContain('замовлення до 15:00')
    expect(sold).not.toContain('Гарантія')
    expect(sold).not.toContain('складі')
    expect(sold).not.toContain('замовлення до')
    expect(sold).toContain('Артикул: FR06-0002.')
  })

  it('first line: «{partType} для {car}.» with a model, the product name without one', () => {
    const withModel = product({
      name: 'Рейка рульова Ford Ranger',
      partType: { name: 'Рейка рульова' } as never,
      model: { name: 'Ranger', brand: { name: 'Ford' } } as never,
    })
    const noModel = product({
      name: 'Диски R16 6x139.7',
      partType: { name: 'Диски' } as never,
    })
    for (const sold of [false, true]) {
      expect(productAutoDescription(null, withModel, { sold, locale: 'uk' })).toMatch(
        /^Рейка рульова для Ford Ranger\. /,
      )
      expect(productAutoDescription(null, noModel, { sold, locale: 'uk' })).toMatch(
        /^Диски R16 6x139\.7\. /,
      )
    }
  })

  it('falls back to the code default when the template is empty', () => {
    const p = product({})
    expect(
      productAutoDescription({ productAutoDescription: '' }, p, { sold: false, locale: 'uk' }),
    ).toBe(productAutoDescription(null, p, { sold: false, locale: 'uk' }))
    // sanity: the default really is the starter template
    expect(AUTO_DESC_DEFAULT).toContain('{partType} для {car}.')
  })
})

describe('richTextToText', () => {
  it('flattens a Lexical document to plain text', () => {
    const doc = {
      root: {
        children: [
          { type: 'paragraph', children: [{ type: 'text', text: 'Перший абзац.' }] },
          {
            type: 'paragraph',
            children: [
              { type: 'text', text: 'Другий ' },
              { type: 'text', text: 'абзац.' },
            ],
          },
        ],
      },
    }
    expect(richTextToText(doc)).toBe('Перший абзац. Другий абзац.')
  })

  it('empty document → empty string', () => {
    expect(richTextToText(null)).toBe('')
    expect(richTextToText({ root: { children: [] } })).toBe('')
  })
})
