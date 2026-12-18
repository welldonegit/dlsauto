import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Photo queue of an import batch (batch 26, ARCH §4.1, §9): one row per photo
 * file of a row's folder. Filled and worked by the worker from 26.2b (read from
 * the archive as a stream, checked, re-encoded without metadata, saved as
 * `media`); the schema is laid down in 26.1 with the rest of the batch tables.
 */
export const ImportPhotos: CollectionConfig = {
  slug: 'import-photos',
  labels: { singular: 'Фото імпорту', plural: 'Фото імпорту' },
  access: {
    read: isAdminOrManager,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: { group: GROUP.service, hidden: true },
  fields: [
    {
      name: 'batch',
      type: 'relationship',
      relationTo: 'import-batches',
      required: true,
      index: true,
      label: 'Партія',
    },
    { name: 'row', type: 'relationship', relationTo: 'import-rows', index: true, label: 'Рядок' },
    { name: 'product', type: 'relationship', relationTo: 'products', label: 'Товар' },
    { name: 'upload', type: 'relationship', relationTo: 'import-uploads', label: 'Архів' },
    // Entry path inside the archive, as decoded (§8).
    { name: 'entryName', type: 'text', required: true, label: 'Файл в архіві' },
    {
      name: 'role',
      type: 'select',
      required: true,
      label: 'Роль',
      options: [
        { label: 'Головне', value: 'main' },
        { label: 'Додаткове', value: 'extra' },
        { label: 'Дефект', value: 'defect' },
      ],
    },
    { name: 'order', type: 'number', label: 'Порядок' },
    {
      name: 'state',
      type: 'select',
      required: true,
      defaultValue: 'queued',
      index: true,
      label: 'Стан',
      options: [
        { label: 'У черзі', value: 'queued' },
        { label: 'Обробляється', value: 'processing' },
        { label: 'Готово', value: 'done' },
        { label: 'Помилка', value: 'error' },
      ],
    },
    { name: 'attempts', type: 'number', defaultValue: 0, label: 'Спроби' },
    { name: 'error', type: 'text', label: 'Помилка' },
    { name: 'media', type: 'relationship', relationTo: 'media', label: 'Медіа' },
  ],
}
