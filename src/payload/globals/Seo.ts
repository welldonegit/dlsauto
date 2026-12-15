import type { Field, GlobalConfig } from 'payload'

import { AUTO_DESC_DEFAULTS } from '@/lib/auto-description'
import { SEO_DEFAULTS } from '@/lib/seo/templates'

import { anyone, isAdmin } from '../access'

/**
 * SEO title/description templates (Stage 8b, DEV_CONTEXT §8). One editable pair
 * per page type, localized (uk/ru). Empty → the code default in
 * `src/lib/seo/templates.ts` (`SEO_DEFAULTS`, also the `defaultValue` here) is
 * used; a manual `seoTitle`/`seoDescription` on the entity still wins over both.
 * Tokens like `{brand}` are substituted from data; a token that resolves empty
 * is dropped. Lengths are clamped (title ~60, description ~155) on render.
 */

const title = (name: keyof typeof SEO_DEFAULTS, label: string, tokens: string): Field => ({
  name,
  type: 'text',
  localized: true,
  defaultValue: SEO_DEFAULTS[name],
  label,
  admin: { description: `Заголовок (~60 знаків). Токени: ${tokens}` },
})

const desc = (name: keyof typeof SEO_DEFAULTS, label: string, tokens: string): Field => ({
  name,
  type: 'textarea',
  localized: true,
  defaultValue: SEO_DEFAULTS[name],
  label,
  admin: { description: `Опис (~155 знаків). Токени: ${tokens}` },
})

export const Seo: GlobalConfig = {
  slug: 'seo',
  label: 'SEO-шаблони',
  access: { read: anyone, update: isAdmin },
  admin: {
    group: 'Система',
    description:
      'Шаблони title і description для типів сторінок. Порожнє поле — застосовується типовий текст. Ручний SEO на самій сторінці/товарі важливіший за шаблон.',
  },
  fields: [
    {
      type: 'collapsible',
      label: 'Головна',
      fields: [
        title('homeTitle', 'Головна — title', '—'),
        desc('homeDescription', 'Головна — description', '—'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Категорія',
      admin: { initCollapsed: true },
      fields: [
        title('categoryTitle', 'Категорія — title', '{category} {count}'),
        desc('categoryDescription', 'Категорія — description', '{category} {count}'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Марка',
      admin: { initCollapsed: true },
      fields: [
        title('brandTitle', 'Марка — title', '{brand} {count}'),
        desc('brandDescription', 'Марка — description', '{brand} {count}'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Модель',
      admin: { initCollapsed: true },
      fields: [
        title('modelTitle', 'Модель — title', '{brand} {model} {years} {count}'),
        desc('modelDescription', 'Модель — description', '{brand} {model} {years} {count}'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Тип + модель',
      admin: { initCollapsed: true },
      fields: [
        title(
          'partTypeModelTitle',
          'Тип + модель — title',
          '{partType} {brand} {model} {years} {count}',
        ),
        desc(
          'partTypeModelDescription',
          'Тип + модель — description',
          '{partType} {brand} {model} {years} {count}',
        ),
      ],
    },
    {
      type: 'collapsible',
      label: 'Товар',
      admin: { initCollapsed: true },
      fields: [
        title(
          'productTitle',
          'Товар — title',
          '{name} {sku} {partType} {position} {brand} {model} {years} (прибрати {sku} = ризик дублів title)',
        ),
        desc(
          'productDescription',
          'Товар — description',
          '{partType} {position} {brand} {model} {years} {car} {condition} {oem} {price} {city} {name} {sku}. « | » — запасний варіант речення: береться перший, де всі токени заповнені ({car} порожній — товар без моделі). Артикул тримати в першому реченні: хвіст обрізається',
        ),
      ],
    },
    {
      type: 'collapsible',
      label: 'Проданий товар',
      admin: { initCollapsed: true },
      fields: [
        title('productSoldTitle', 'Продано — title', '{name} {sku} {partType} {brand} {model}'),
        desc(
          'productSoldDescription',
          'Продано — description',
          '{name} {sku} {brand} {model} (прибрати {sku} = ризик дублів description)',
        ),
      ],
    },
    {
      // Auto product «Опис» templates (owner 03.12). Same token mechanism as the
      // SEO templates, but the render is line-based: one sentence per line, a line
      // with any empty token drops whole, ` | ` gives per-line fallbacks, result is
      // one paragraph. The text is built from the product at render time — never
      // stored on the product (src/lib/auto-description.ts). Avoid wording that
      // must agree in gender/case with the part name («вживана/вживаний»).
      type: 'collapsible',
      label: 'Опис товару (авто)',
      admin: { initCollapsed: true },
      fields: [
        {
          name: 'productAutoDescription',
          type: 'textarea',
          localized: true,
          defaultValue: AUTO_DESC_DEFAULTS.productAutoDescription,
          label: 'Опис товару (в наявності)',
          admin: {
            description:
              'По реченню в рядку; рядок із порожньою підстановкою зникає; « | » — запасний варіант рядка. Токени: {partType} {name} {car} {position} {alsoFits} {specs} {condition} {donorYear} {donorMileage} {oem} {sku} {warranty} {city} {shipTime}',
          },
        },
        {
          name: 'productAutoDescriptionSold',
          type: 'textarea',
          localized: true,
          defaultValue: AUTO_DESC_DEFAULTS.productAutoDescriptionSold,
          label: 'Опис товару (продано)',
          admin: {
            description: 'Ті самі рядки без гарантії, складу й відправки. Токени — як вище.',
          },
        },
      ],
    },
    {
      type: 'collapsible',
      label: 'Статична сторінка',
      admin: { initCollapsed: true },
      fields: [
        title('pageTitle', 'Сторінка — title', '{title}'),
        desc('pageDescription', 'Сторінка — description', '{title}'),
      ],
    },
  ],
}
