import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * KeyCRM tasks of the «Фіди» page (batch 26, ARCH §14, §17): «Звірити з
 * KeyCRM» (`check` — read only), «Прив'язати знайдені» (`link`) and the file
 * «Не пов'язані з KeyCRM» (`file` — a fresh reconcile, then the export). The
 * page only queues a row; the worker runs it (one KeyCRM limiter, ARCH §14)
 * and writes the result; the page polls it. One task at a time: a partial
 * unique index (`… WHERE state IN ('queued','running')`, migration) refuses a
 * second one — a double click or a second tab gets «вже йде». Written by the
 * server only.
 */
export const KEYCRM_CHECK_KINDS = ['check', 'link', 'file'] as const
export type KeycrmCheckKind = (typeof KEYCRM_CHECK_KINDS)[number]

export const KeycrmChecks: CollectionConfig = {
  slug: 'keycrm-checks',
  labels: { singular: 'Звірка з KeyCRM', plural: 'Звірки з KeyCRM' },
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
    defaultColumns: ['id', 'kind', 'state', 'author', 'createdAt'],
  },
  defaultSort: '-createdAt',
  fields: [
    {
      name: 'kind',
      type: 'select',
      required: true,
      label: 'Дія',
      options: [
        { label: 'Звірити з KeyCRM', value: 'check' },
        { label: "Прив'язати знайдені", value: 'link' },
        { label: "Файл «Не пов'язані з KeyCRM»", value: 'file' },
      ],
    },
    {
      name: 'state',
      type: 'select',
      required: true,
      defaultValue: 'queued',
      index: true,
      label: 'Стан',
      options: [
        { label: 'У черзі', value: 'queued' },
        { label: 'Виконується', value: 'running' },
        { label: 'Готово', value: 'done' },
        { label: 'Помилка', value: 'failed' },
      ],
    },
    { name: 'author', type: 'relationship', relationTo: 'users', label: 'Хто' },
    {
      // Optional filter of the «Не пов'язані» file and the check: one import batch.
      name: 'batch',
      type: 'relationship',
      relationTo: 'import-batches',
      label: 'Партія імпорту',
    },
    { name: 'startedAt', type: 'date', label: 'Почато' },
    { name: 'finishedAt', type: 'date', label: 'Завершено' },
    {
      // Groups with sku lists (see `src/lib/keycrm/checks.ts` CheckResult).
      name: 'result',
      type: 'json',
      label: 'Підсумок',
    },
    { name: 'error', type: 'text', label: 'Помилка' },
  ],
}
