import type { CollectionConfig } from 'payload'

import { isAdminOrManager, publishedOrStaff } from '../access'
import { publishedField, slugField } from '../fields'
import { GROUP } from '../groups'

/**
 * Vacancies (DEV_CONTEXT §4, STAGE_VACANCIES): one per open position; the list
 * on «Вакансії» and the vacancy's own page `/vacancies/<slug>` with the reply
 * form. Fields follow the export's manifest (card: direction, title, format
 * chips, experience, salary; page: + description sections). Order — `orderable`
 * (ADR 007). Texts localized; an empty ru falls back to uk.
 */
export const Vacancies: CollectionConfig = {
  slug: 'vacancies',
  labels: { singular: 'Вакансія', plural: 'Вакансії' },
  orderable: true,
  access: {
    read: publishedOrStaff,
    create: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdminOrManager,
  },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'direction', 'published'],
    group: GROUP.content,
  },
  fields: [
    { name: 'title', type: 'text', required: true, localized: true, label: 'Назва' },
    slugField('title'),
    {
      type: 'row',
      fields: [
        { name: 'direction', type: 'text', localized: true, label: 'Напрям' },
        { name: 'experience', type: 'text', localized: true, label: 'Досвід роботи' },
        { name: 'salary', type: 'text', localized: true, label: 'Зарплата' },
      ],
    },
    {
      name: 'format',
      type: 'textarea',
      localized: true,
      label: 'Формат роботи',
      admin: {
        description: 'Кожна позначка — з нового рядка, наприклад «На місці», «Повний день».',
      },
    },
    {
      name: 'sections',
      type: 'array',
      label: 'Опис',
      labels: { singular: 'Блок опису', plural: 'Блоки опису' },
      admin: { description: 'Розділи сторінки вакансії: заголовок і список пунктів під ним.' },
      fields: [
        { name: 'title', type: 'text', required: true, localized: true, label: 'Заголовок' },
        {
          name: 'items',
          type: 'textarea',
          localized: true,
          label: 'Пункти',
          admin: { description: 'Кожен пункт — з нового рядка.' },
        },
      ],
    },
    publishedField,
  ],
}
