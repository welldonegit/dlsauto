import type { CollectionConfig } from 'payload'

import { isAdmin, publishedOrStaff } from '../access'
import { publishedField, seoFields, slugField } from '../fields'
import { GROUP } from '../groups'

/**
 * Categories (DEV_CONTEXT §4): flat, one level. Localized: name, description,
 * seo*. Slug is shared across languages.
 */
export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: { singular: 'Категорія', plural: 'Категорії' },
  orderable: true,
  access: { read: publishedOrStaff, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'published'],
    group: GROUP.refs,
  },
  fields: [
    { name: 'name', type: 'text', required: true, localized: true, label: 'Назва' },
    slugField('name'),
    {
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
      label: 'Фото',
      admin: { description: 'Фото деталі на білому тлі, без фону навколо.' },
    },
    // Not shown: the category page and its SEO use seoDescription / the template
    // (audit 18.12) — hidden, data kept.
    {
      name: 'description',
      type: 'textarea',
      localized: true,
      label: 'Опис',
      admin: { hidden: true },
    },
    {
      name: 'specTemplate',
      type: 'array',
      label: 'Шаблон характеристик',
      labels: { singular: 'Характеристика', plural: 'Характеристики' },
      admin: {
        // DEV_CONTEXT §4, Р6: values are filled in the product (specValues).
        description:
          'Які характеристики є в товарів цієї категорії. Значення заповнюються в картці товару, у «Характеристиках категорії».',
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'key',
              type: 'text',
              required: true,
              label: 'Ключ',
              admin: {
                description:
                  'Службова назва латиницею без пробілів, наприклад engineCode. Після створення не змінюйте.',
              },
            },
            { name: 'name', type: 'text', required: true, localized: true, label: 'Назва' },
          ],
        },
        {
          type: 'row',
          fields: [
            {
              name: 'type',
              type: 'select',
              required: true,
              defaultValue: 'text',
              label: 'Формат',
              options: [
                { label: 'текст', value: 'text' },
                { label: 'число', value: 'number' },
                { label: 'список', value: 'select' },
              ],
            },
            {
              name: 'unit',
              type: 'text',
              label: 'Одиниця',
              admin: { description: 'Наприклад, «л» чи «мм». Можна не заповнювати.' },
            },
            {
              name: 'required',
              type: 'checkbox',
              defaultValue: false,
              label: 'Обовʼязкова',
            },
          ],
        },
        {
          name: 'options',
          type: 'array',
          label: 'Варіанти (для списку)',
          labels: { singular: 'Варіант', plural: 'Варіанти' },
          admin: { condition: (_, s) => s?.type === 'select' },
          fields: [
            { name: 'value', type: 'text', required: true, localized: true, label: 'Значення' },
          ],
        },
        {
          name: 'requiredForTypes',
          type: 'relationship',
          relationTo: 'part-types',
          hasMany: true,
          label: 'Обовʼязкова для типів',
          admin: {
            description: 'Порожньо — «Обовʼязкова» діє для всієї категорії. Можна не заповнювати.',
          },
        },
      ],
    },
    seoFields(),
    publishedField,
  ],
}
