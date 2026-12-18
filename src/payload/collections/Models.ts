import type { CollectionConfig } from 'payload'

import { isAdmin, publishedOrStaff } from '../access'
import { publishedField, slugField } from '../fields'
import { GROUP } from '../groups'

/**
 * Models = a generation (DEV_CONTEXT §4): brand, name, generation (opt),
 * yearFrom, yearTo (null = present), bodyType (grouping only, hidden in UI),
 * twinName (opt), donorPhoto (opt), order, published. No localized fields.
 * `partsCount` (in-stock products) is computed in the data layer, not stored.
 */
export const Models: CollectionConfig = {
  slug: 'models',
  labels: { singular: 'Модель', plural: 'Моделі' },
  orderable: true,
  access: { read: publishedOrStaff, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'brand', 'yearFrom', 'yearTo', 'published'],
    group: GROUP.refs,
  },
  fields: [
    { name: 'brand', type: 'relationship', relationTo: 'brands', required: true, label: 'Марка' },
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Модель',
      admin: { description: 'Наприклад, «L200».' },
    },
    slugField('name'),
    {
      name: 'skuPrefix',
      type: 'text',
      unique: true,
      label: 'Префікс артикула',
      admin: {
        description:
          // Prefix rules: docs/products/SKU_PREFIXES.md.
          'Латиниця і цифри, наприклад «FR06». Нові товари цієї моделі отримують артикул ' +
          'FR06-0001, FR06-0002… самі.',
      },
    },
    {
      name: 'generation',
      type: 'text',
      label: 'Покоління',
      admin: { description: 'Наприклад, «IV» чи «WK». Можна не заповнювати.' },
    },
    {
      type: 'row',
      fields: [
        { name: 'yearFrom', type: 'number', label: 'Рік від' },
        {
          name: 'yearTo',
          type: 'number',
          label: 'Рік до',
          admin: { description: 'Порожньо — випускається дотепер.' },
        },
      ],
    },
    {
      name: 'bodyType',
      type: 'select',
      label: 'Тип кузова',
      admin: {
        description:
          'Потрібен, щоб модель потрапила в розділ «на пікапи» чи «на позашляховики». Покупцям не показується.',
      },
      options: [
        { label: 'Пікап', value: 'pickup' },
        { label: 'Позашляховик', value: 'suv' },
        { label: 'Легкове', value: 'passenger' },
      ],
    },
    {
      name: 'twinName',
      type: 'text',
      label: 'Назва-близнюк',
      admin: {
        description: 'Інша назва тієї ж машини, наприклад «Pathfinder». Можна не заповнювати.',
      },
    },
    {
      name: 'donorPhoto',
      type: 'upload',
      relationTo: 'media',
      label: 'Фото донора',
      admin: {
        description:
          'Поки не показується на сайті — увімкнемо, коли фото буде в усіх моделей. Можна не заповнювати.',
      },
    },
    publishedField,
  ],
}
