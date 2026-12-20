import type { CollectionConfig } from 'payload'

import { normalizeTerm } from '@/lib/ru/normalize'

import { isAdminOrManager, publishedOrStaff } from '../access'
import { GROUP } from '../groups'

/**
 * «Словник перекладу (uk → ru)» (STAGE_RU_1, owner 20.12; DEV_CONTEXT §4). The
 * Russian name, condition and «Додатково» of a product are the Ukrainian ones
 * with words and phrases swapped by this dictionary — same order, Latin, digits
 * and codes untouched. Only rows with a translation AND `published` are used.
 * Unknown words are added by the worker job «ru-auto» with no translation and
 * unpublished; the client fills them in. `productCount` is service data kept by
 * the job. Not localized: the row itself is the uk → ru pair.
 */
export const RuDictionary: CollectionConfig = {
  slug: 'ru-dictionary',
  labels: { singular: 'Слово словника', plural: 'Словник перекладу (uk → ru)' },
  access: {
    read: publishedOrStaff,
    create: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdminOrManager,
  },
  admin: {
    useAsTitle: 'term',
    defaultColumns: ['term', 'replacement', 'published', 'productCount'],
    group: GROUP.refs,
    description:
      'За цим словником сайт сам перекладає російською назву, стан і характеристики товарів. Нове слово сайт додає сюди сам — без перекладу і неопублікованим.',
  },
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (!data) return data
        if (typeof data.term === 'string') data.term = normalizeTerm(data.term)
        if (typeof data.replacement === 'string') {
          const r = data.replacement.trim().replace(/\s+/g, ' ')
          data.replacement = r || null
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'term',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      label: 'Українською',
      admin: {
        description:
          'Слово або фраза малими літерами, як у назві товару: «задній», «у зборі». Великі літери сайт збереже сам.',
      },
    },
    {
      name: 'replacement',
      type: 'text',
      label: 'Російською',
      admin: {
        description: 'Переклад: «задний», «в сборе». Порожньо — слово лишиться українським.',
      },
    },
    {
      name: 'published',
      type: 'checkbox',
      defaultValue: true,
      label: 'Опубліковано',
      admin: {
        position: 'sidebar',
        description:
          'Увімкніть, щоб переклад працював. Товари оновляться самі приблизно за 10 хвилин.',
      },
    },
    {
      name: 'productCount',
      type: 'number',
      label: 'Кількість товарів',
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'У скількох товарах є це слово. Рахує сайт.',
      },
    },
  ],
}
