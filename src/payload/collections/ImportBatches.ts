import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Import batch — one upload of a client table plus its photo archives
 * («Імпорт товарів», batch 26, ARCH §4). Written by the server only (the import
 * routes and the worker); the page `/admin/product-import` is its UI, so the
 * collection is hidden from the menu. `active` holds the «one active import»
 * lock: a partial unique index (`… WHERE active`, migration) lets only one row
 * be active, so two tabs racing to start a batch cannot both succeed. Active
 * from the first upload until drafts are created (26.2); photos and the KeyCRM
 * transfer do not hold it.
 */
export const IMPORT_BATCH_STATUSES = [
  'uploading',
  'review',
  'creating',
  'done',
  'cancelled',
] as const
export type ImportBatchStatus = (typeof IMPORT_BATCH_STATUSES)[number]

export const ImportBatches: CollectionConfig = {
  slug: 'import-batches',
  labels: { singular: 'Партія імпорту', plural: 'Партії імпорту' },
  access: {
    read: isAdminOrManager,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: {
    group: GROUP.service,
    hidden: true,
    useAsTitle: 'id',
    defaultColumns: ['id', 'status', 'author', 'createdAt'],
  },
  defaultSort: '-createdAt',
  fields: [
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'uploading',
      index: true,
      label: 'Стан',
      options: [
        { label: 'Завантаження файлів', value: 'uploading' },
        { label: 'Перевірка', value: 'review' },
        { label: 'Створення товарів', value: 'creating' },
        { label: 'Завершено', value: 'done' },
        { label: 'Скасовано', value: 'cancelled' },
      ],
    },
    {
      // The lock: true while uploading / review / creating. Unique among `true`
      // rows (partial index in the migration).
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      index: true,
      label: 'Активна',
    },
    { name: 'author', type: 'relationship', relationTo: 'users', label: 'Автор' },
    {
      // Detected from the table's headers (ARCH §10): the client's v4 / v5 or
      // this batch's own template (26).
      name: 'template',
      type: 'select',
      label: 'Шаблон таблиці',
      options: [
        { label: 'v4', value: 'v4' },
        { label: 'v5', value: 'v5' },
        { label: 'Шаблон сайту', value: 'site' },
      ],
    },
    {
      // «Нові надходження» (26.2, Р38): receivedAt = import date when on.
      name: 'newArrivals',
      type: 'checkbox',
      defaultValue: true,
      label: 'Нові надходження',
    },
    {
      // Last upload / check / user action — «завис» after an hour without it.
      name: 'lastActivityAt',
      type: 'date',
      label: 'Остання дія',
    },
    // Archive-level messages (skipped service files, folders without a row…).
    { name: 'archiveNotes', type: 'json', label: 'Повідомлення по архівах' },
    // Totals for the history (rows, created, updated, errors, photos…; 26.2+).
    { name: 'totals', type: 'json', label: 'Підсумки' },
    { name: 'cancelledAt', type: 'date', label: 'Скасовано' },
    { name: 'cancelledBy', type: 'relationship', relationTo: 'users', label: 'Скасував' },
  ],
}
