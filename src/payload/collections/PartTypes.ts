import type { CollectionConfig } from 'payload'

import { anyone, isAdmin } from '../access'
import { slugField } from '../fields'
import { partTypeNameValidate } from './part-type-name'
import { GROUP } from '../groups'

/**
 * PartTypes (DEV_CONTEXT §4, CATALOG_PLAN §7) — the 107-type reference book.
 * Each type belongs to one category and carries a `positionRule` (which side /
 * axis is mandatory), a `broad` flag (wide catch-all types take alternatives by
 * OEM only, Р35), `relatedTypes[]` with a side condition for "З цим купують"
 * (Р37/Р45) and `aliases[]` (name hints for the Prom importer). The product's
 * `category` is derived from its `partType` (Р7), so the type owns the category.
 * `name` is localized (STAGE_RU_3, owner 20.12): uk is the source for imports,
 * KeyCRM and the table; the storefront reads the current locale (fallback uk).
 */
export const PartTypes: CollectionConfig = {
  slug: 'part-types',
  labels: { singular: 'Тип деталі', plural: 'Типи деталей' },
  access: { read: anyone, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'category', 'positionRule', 'broad'],
    group: GROUP.refs,
    description: 'Типи деталей. Від типу залежить категорія товару.',
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      localized: true,
      label: 'Тип деталі',
      // Required in uk only (STAGE_RU_3, owner 21.12): ru may stay empty — then
      // /ru shows the uk name (fallback), and «--revert» can empty ru again.
      validate: partTypeNameValidate,
    },
    // URL slug for the «тип + модель» landing page (§8); generated from the
    // name, editable. Stage 8c.
    slugField('name'),
    {
      type: 'row',
      fields: [
        {
          name: 'category',
          type: 'relationship',
          relationTo: 'categories',
          required: true,
          label: 'Категорія',
        },
        {
          name: 'positionRule',
          type: 'select',
          required: true,
          defaultValue: 'none',
          label: 'Правило сторони',
          admin: { description: 'Чи треба в товарі вказувати сторону або розташування.' },
          options: [
            { label: 'Обовʼязково ліва / права', value: 'lr' },
            { label: 'Обовʼязково передня / задня', value: 'fb' },
            { label: 'Бажано вказати, не обовʼязково', value: 'any' },
            { label: 'Обовʼязково водійська / пасажирська', value: 'seat' },
            { label: 'Не потрібно', value: 'none' },
          ],
        },
      ],
    },
    {
      name: 'broad',
      type: 'checkbox',
      defaultValue: false,
      label: 'Широкий тип (альтернативи лише за OEM)',
      admin: {
        position: 'sidebar',
        // Р35: a catch-all type — alternatives only by OEM of the same type.
        description:
          'Для широких типів, куди потрапляють дуже різні деталі. Схожі деталі підбираються лише за однаковим OEM-номером.',
      },
    },
    {
      name: 'bulky',
      type: 'checkbox',
      defaultValue: false,
      label: 'Габаритна (потрібна передплата)',
      admin: {
        position: 'sidebar',
        description:
          // DEV_CONTEXT §5: a bulky part allows only prepayment or full payment.
          'Великі й важкі деталі (двигун, КПП, мости, двері, капот, бампер тощо): з такою деталлю в кошику — лише передплата або повна оплата. Для окремого товару можна змінити в полі «Габаритність».',
      },
    },
    {
      name: 'relatedTypes',
      type: 'array',
      label: 'Звʼязки «З цим купують»',
      labels: { singular: 'Звʼязок', plural: 'Звʼязки' },
      admin: {
        // Р37/Р45: candidate type + side condition.
        description:
          'Які типи деталей пропонувати в блоці «З цим купують» і з якої сторони (та сама, протилежна чи будь-яка). Можна не заповнювати.',
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'type',
              type: 'relationship',
              relationTo: 'part-types',
              required: true,
              label: 'Тип',
            },
            {
              name: 'side',
              type: 'select',
              required: true,
              defaultValue: 'any',
              label: 'Сторона',
              options: [
                { label: 'та сама', value: 'same' },
                { label: 'протилежна', value: 'opposite' },
                { label: 'будь-яка', value: 'any' },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'aliases',
      type: 'array',
      label: 'Синоніми назви (підказка імпорту)',
      labels: { singular: 'Синонім', plural: 'Синоніми' },
      admin: {
        description: 'Слова в назві товару, за якими імпорт впізнає цей тип. Можна не заповнювати.',
      },
      fields: [{ name: 'value', type: 'text', required: true, label: 'Слово' }],
    },
  ],
}
