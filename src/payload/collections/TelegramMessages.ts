import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access'
import { GROUP } from '../groups'

/**
 * Telegram outbox (DEV_CONTEXT §4/§6, STAGE_TELEGRAM_NOTIFY_25): one row per
 * new order / lead / review (and one for a lead's photos; price alerts — `prices`), written by the site
 * right after the record, sent by the worker with retries. `sent` and `failed` rows are deleted by the
 * worker 30 days after sending / failing. Admin only; rows are created by the
 * server (Local API), never from the admin.
 */
export const TelegramMessages: CollectionConfig = {
  slug: 'telegram-messages',
  labels: { singular: 'Повідомлення Telegram', plural: 'Повідомлення Telegram' },
  access: {
    read: isAdmin,
    create: () => false,
    update: isAdmin,
    delete: isAdmin,
  },
  admin: {
    group: GROUP.service,
    useAsTitle: 'key',
    defaultColumns: ['key', 'status', 'attempts', 'createdAt'],
    description:
      'Журнал повідомлень, які сайт надсилає в Telegram-чат менеджерів. Через 30 днів записи видаляються самі.',
  },
  defaultSort: '-createdAt',
  fields: [
    {
      // `<kind>:<id>` — one event, one row (`lead-photos:<lead id>` — the lead's photos).
      name: 'key',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      label: 'Подія',
      admin: { readOnly: true },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'kind',
          type: 'select',
          required: true,
          label: 'Тип',
          options: [
            { label: 'Замовлення', value: 'order' },
            { label: 'Заявка', value: 'lead' },
            { label: 'Відгук', value: 'review' },
            // The lead's photos, sent after its message (owner 14.12, §6).
            { label: 'Фото заявки', value: 'lead-photos' },
            // Price alerts (Р92, STAGE_PRICE_SYNC_1): KeyCRM unreadable, a round
            // waiting for confirmation, a price that did not reach Prom.
            { label: 'Ціни', value: 'prices' },
          ],
          admin: { readOnly: true },
        },
        {
          name: 'refId',
          type: 'text',
          required: true,
          label: 'Номер запису',
          admin: { readOnly: true },
        },
      ],
    },
    {
      name: 'text',
      type: 'textarea',
      required: true,
      label: 'Текст повідомлення',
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
      ],
    },
    {
      type: 'row',
      fields: [
        { name: 'nextAttemptAt', type: 'date', index: true, label: 'Наступна спроба' },
        {
          name: 'sentAt',
          type: 'date',
          index: true,
          label: 'Надіслано',
          admin: { readOnly: true },
        },
        {
          name: 'failedAt',
          type: 'date',
          index: true,
          label: 'Не надіслано з',
          admin: { readOnly: true },
        },
      ],
    },
    { name: 'lastError', type: 'text', label: 'Остання помилка', admin: { readOnly: true } },
  ],
}
