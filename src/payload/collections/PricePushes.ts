import type { CollectionConfig } from 'payload'

import { isAdmin, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * «Ціни на Prom» (DEV_CONTEXT §4, Р92, STAGE_PRICE_SYNC_1): one row per product
 * — the queue and the log of sending its price to Prom. A price change of a
 * product with a promId (hook in Products, behind PROM_PRICE_PUSH) puts the row
 * to `pending`; the worker sends the product's price AT SENDING TIME (the latest
 * price wins) as `{ id: promId, price }` and marks it `sent` (`sentPrice`,
 * `sentAt`) or retries (1, 2, 5, 15, 30, 60 min), `failed` after 5 failures
 * (Telegram). No price history: «what reached Prom and when» is `sentPrice` /
 * `sentAt`. Rows are written by the server only.
 */
export const PricePushes: CollectionConfig = {
  slug: 'price-pushes',
  labels: { singular: 'Ціна на Prom', plural: 'Ціни на Prom' },
  access: {
    read: isAdminOrManager,
    create: () => false,
    update: isAdmin,
    delete: isAdmin,
  },
  admin: {
    group: GROUP.service,
    useAsTitle: 'product',
    defaultColumns: ['product', 'status', 'attempts', 'sentPrice', 'sentAt', 'lastError'],
    description:
      'Журнал: які ціни сайт відправив на Prom. Щоб знайти невдалі — фільтр «Статус = Не надіслано», причина — в колонці «Остання помилка».',
  },
  defaultSort: '-updatedAt',
  fields: [
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'products',
      required: true,
      unique: true,
      index: true,
      label: 'Товар',
      admin: { readOnly: true },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'status',
          type: 'select',
          required: true,
          defaultValue: 'pending',
          index: true,
          label: 'Статус',
          options: [
            { label: 'Чекає', value: 'pending' },
            { label: 'Надіслано', value: 'sent' },
            { label: 'Не надіслано', value: 'failed' },
          ],
        },
        { name: 'attempts', type: 'number', defaultValue: 0, label: 'Спроб' },
        { name: 'nextAttemptAt', type: 'date', index: true, label: 'Наступна спроба' },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'sentPrice',
          type: 'number',
          label: 'Надіслана ціна, ₴',
          admin: { readOnly: true },
        },
        { name: 'sentAt', type: 'date', label: 'Надіслано', admin: { readOnly: true } },
      ],
    },
    { name: 'lastError', type: 'text', label: 'Остання помилка', admin: { readOnly: true } },
  ],
}
