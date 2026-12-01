import type { Field, GlobalConfig } from 'payload'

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
          '{partType} {position} {brand} {model} {years} {condition} {oem} {price} {city} {name}',
        ),
      ],
    },
    {
      type: 'collapsible',
      label: 'Проданий товар',
      admin: { initCollapsed: true },
      fields: [
        title('productSoldTitle', 'Продано — title', '{name} {sku} {partType} {brand} {model}'),
        desc('productSoldDescription', 'Продано — description', '{name} {brand} {model}'),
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
