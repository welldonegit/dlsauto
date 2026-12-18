import type { CollectionConfig } from 'payload'

import { parseTime, validateScheduleRows } from '@/lib/hours'
import { parseMapEmbed } from '@/lib/maps-embed'

import { anyone, isAdmin } from '../access'
import { GROUP } from '../groups'

/**
 * Pickup points (DEV_CONTEXT §4): name, address, schedule, mapCoords, mapEmbedUrl,
 * phone, isDefault, published. `schedule` is structured (rows of weekdays +
 * opening/closing time, owner 16.12) so the "Зараз відкрито" status can be
 * computed in Europe/Kyiv (src/lib/hours). Scales to N points. Only `published` points are shown on the
 * site (`getPickupPoints`); Дніпро is unpublished — planned, not operating yet
 * (ADR 0004 kept for the future, 01.12).
 */
const WEEKDAYS = [
  { label: 'Понеділок', value: '1' },
  { label: 'Вівторок', value: '2' },
  { label: 'Середа', value: '3' },
  { label: 'Четвер', value: '4' },
  { label: "П'ятниця", value: '5' },
  { label: 'Субота', value: '6' },
  { label: 'Неділя', value: '7' },
]

export const PickupPoints: CollectionConfig = {
  slug: 'pickup-points',
  labels: { singular: 'Пункт видачі', plural: 'Пункти видачі' },
  orderable: true,
  access: { read: anyone, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'address', 'phone', 'isDefault'],
    group: GROUP.refs,
  },
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Місто / назва', localized: true },
    { name: 'address', type: 'text', required: true, label: 'Адреса', localized: true },
    // Only schema.org `telephone` (lib/seo/jsonld.ts) reads it — audit 18.12.
    {
      name: 'phone',
      type: 'text',
      label: 'Телефон',
      admin: { description: 'На сайті не показується — для Google (розмітка schema.org).' },
    },
    {
      // Owner 16.12 (client brief 16.12): a list of rows «days + opening +
      // closing» instead of one weekday range with one pair of hours. Days do
      // not repeat across rows; a day in no row is a day off (no separate field
      // or text for days off). No rows → «графік уточнюється». Shown by one
      // formatter for the whole site (src/lib/schedule.ts).
      name: 'schedule',
      type: 'array',
      label: 'Графік роботи',
      labels: { singular: 'Рядок графіка', plural: 'Рядки графіка' },
      admin: {
        description:
          'Кожен рядок — дні та години, наприклад Пн–Пт 9:00–18:00 і окремим рядком Сб 9:00–15:00. Один день — лише в одному рядку; день, якого немає в жодному рядку, — вихідний. Порожньо — на сайті «графік уточнюється».',
      },
      validate: (value: unknown) => validateScheduleRows(value),
      fields: [
        {
          name: 'days',
          type: 'select',
          hasMany: true,
          required: true,
          options: WEEKDAYS,
          label: 'Дні',
        },
        {
          type: 'row',
          fields: [
            {
              name: 'opens',
              type: 'text',
              required: true,
              label: 'Відкриття (ГГ:ХХ)',
              admin: { placeholder: '9:00' },
              validate: (value: unknown) =>
                parseTime(value) != null || 'Час у форматі ГГ:ХХ, напр. 9:00.',
            },
            {
              name: 'closes',
              type: 'text',
              required: true,
              label: 'Закриття (ГГ:ХХ)',
              admin: { placeholder: '18:00' },
              validate: (value: unknown) =>
                parseTime(value) != null || 'Час у форматі ГГ:ХХ, напр. 18:00.',
            },
          ],
        },
      ],
    },
    {
      name: 'mapCoords',
      type: 'group',
      label: 'Координати на карті',
      // Only schema.org `geo` reads it; the «Контакти» map is mapEmbedUrl (audit 18.12).
      admin: {
        description:
          'На карті сайту не показується — для Google (розмітка schema.org). Карту на «Контактах» задає поле «Карта Google».',
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'lat', type: 'number', label: 'Широта' },
            { name: 'lng', type: 'number', label: 'Довгота' },
          ],
        },
      ],
    },
    {
      // Batch 14 (owner 07.12): keyless Google Maps embed on «Контакти». A whole
      // «Вбудувати карту» iframe code is reduced to its src; other links refused.
      name: 'mapEmbedUrl',
      type: 'text',
      label: 'Карта Google (посилання для вбудовування)',
      admin: {
        description:
          'Google Карти → знайти адресу → «Поділитися» → «Вбудувати карту» → скопіювати. ' +
          'Можна вставити весь скопійований код — сайт сам залишить потрібне посилання. ' +
          'Порожньо — на сторінці «Контакти» замість карти заглушка.',
      },
      hooks: {
        beforeValidate: [
          ({ value }) => {
            const r = parseMapEmbed(value)
            // a refused value is kept as typed so `validate` can report it
            return r.ok ? r.url : value
          },
        ],
      },
      validate: (value: unknown) =>
        parseMapEmbed(value).ok ||
        'Потрібне посилання для вбудовування Google Карт: https://www.google.com/maps/embed?… або код <iframe …> з ним.',
    },
    {
      name: 'isDefault',
      type: 'checkbox',
      defaultValue: false,
      label: 'Пункт за замовчуванням',
    },
    {
      name: 'published',
      type: 'checkbox',
      defaultValue: false,
      label: 'Опубліковано (показувати на сайті)',
      admin: {
        position: 'sidebar',
        // 01.12: Дніпро is not open yet — keep it unpublished.
        description: 'Увімкніть, щоб показати пункт на сайті.',
      },
    },
  ],
}
