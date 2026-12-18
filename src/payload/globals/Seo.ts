import type { Field, GlobalConfig } from 'payload'

import { AUTO_DESC_DEFAULTS } from '@/lib/auto-description'
import { SEO_DEFAULTS } from '@/lib/seo/templates'

import { anyone, isAdmin } from '../access'
import { GROUP } from '../groups'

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
  admin: { description: `Заголовок, до 60 знаків. Можна вставляти: ${tokens}` },
})

const desc = (name: keyof typeof SEO_DEFAULTS, label: string, tokens: string): Field => ({
  name,
  type: 'textarea',
  localized: true,
  defaultValue: SEO_DEFAULTS[name],
  label,
  admin: { description: `Опис, до 155 знаків. Можна вставляти: ${tokens}` },
})

export const Seo: GlobalConfig = {
  slug: 'seo',
  label: 'SEO-шаблони',
  access: { read: anyone, update: isAdmin },
  admin: {
    group: GROUP.content,
    description:
      'Як складаються заголовок і опис сторінок для Google. Порожнє поле — береться типовий текст. Якщо в самому товарі чи на сторінці заповнено блок «Для Google (SEO)», діє він, а не шаблон.',
  },
  fields: [
    {
      type: 'collapsible',
      label: 'Головна',
      fields: [
        title('homeTitle', 'Головна — заголовок', '—'),
        desc('homeDescription', 'Головна — опис', '—'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Категорія',
      admin: { initCollapsed: true },
      fields: [
        title('categoryTitle', 'Категорія — заголовок', '{category} {count}'),
        desc('categoryDescription', 'Категорія — опис', '{category} {count}'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Марка',
      admin: { initCollapsed: true },
      fields: [
        title('brandTitle', 'Марка — заголовок', '{brand} {count}'),
        desc('brandDescription', 'Марка — опис', '{brand} {count}'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Модель',
      admin: { initCollapsed: true },
      fields: [
        title('modelTitle', 'Модель — заголовок', '{brand} {model} {years} {count}'),
        desc('modelDescription', 'Модель — опис', '{brand} {model} {years} {count}'),
      ],
    },
    {
      type: 'collapsible',
      label: 'Тип + модель',
      admin: { initCollapsed: true },
      fields: [
        title(
          'partTypeModelTitle',
          'Тип + модель — заголовок',
          '{partType} {brand} {model} {years} {count}',
        ),
        desc(
          'partTypeModelDescription',
          'Тип + модель — опис',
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
          'Товар — заголовок',
          '{name} {sku} {partType} {position} {brand} {model} {years}. Без {sku} у різних товарів можуть збігтися заголовки',
        ),
        desc(
          'productDescription',
          'Товар — опис',
          '{partType} {position} {brand} {model} {years} {car} {condition} {oem} {price} {city} {name} {sku}. « | » розділяє запасні варіанти речення: береться перший, у якому все заповнено ({car} порожній, якщо в товару немає моделі). Артикул пишіть у першому реченні — кінець довгого опису обрізається',
        ),
      ],
    },
    {
      type: 'collapsible',
      label: 'Проданий товар',
      admin: { initCollapsed: true },
      fields: [
        title('productSoldTitle', 'Продано — заголовок', '{name} {sku} {partType} {brand} {model}'),
        desc(
          'productSoldDescription',
          'Продано — опис',
          '{name} {sku} {brand} {model}. Без {sku} у різних товарів можуть збігтися описи',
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
              'Одне речення — один рядок. Якщо підстановка в рядку порожня, рядок не показується. « | » розділяє запасні варіанти рядка. Можна вставляти: {partType} {name} {car} {position} {alsoFits} {specs} {condition} {donorYear} {donorMileage} {oem} {sku} {warranty} {city} {shipTime}',
          },
        },
        {
          name: 'productAutoDescriptionSold',
          type: 'textarea',
          localized: true,
          defaultValue: AUTO_DESC_DEFAULTS.productAutoDescriptionSold,
          label: 'Опис товару (продано)',
          admin: {
            description:
              'Ті самі рядки, але без гарантії, складу й відправки. Підстановки — як вище.',
          },
        },
      ],
    },
    {
      type: 'collapsible',
      label: 'Статична сторінка',
      admin: { initCollapsed: true },
      fields: [
        title('pageTitle', 'Сторінка — заголовок', '{title}'),
        desc('pageDescription', 'Сторінка — опис', '{title}'),
      ],
    },
  ],
}
