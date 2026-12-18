import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Transfer of a new product to KeyCRM (batch 26, ARCH §11.5, §17): one row per
 * product, the stage it reached. The stage is written BEFORE the request, so a
 * restart knows what was asked: a card found by sku while the stage is
 * `create_requested` / `created` is our own; `stock_requested` means the
 * initial stock may or may not be written — read KeyCRM, never write blindly.
 *  - path `file` (26.4, path Б): the card came from the file «Не пов'язані з
 *    KeyCRM»; the site writes only the initial stock (`stock_requested` →
 *    `stock_written` → `done`);
 *  - path `api` (26.5, path А): creation by the Р84 worker.
 * Written by the server only.
 */
export const KeycrmTransfers: CollectionConfig = {
  slug: 'keycrm-transfers',
  labels: { singular: 'Передача в KeyCRM', plural: 'Передачі в KeyCRM' },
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
    defaultColumns: ['id', 'product', 'path', 'stage', 'stageAt'],
  },
  defaultSort: '-createdAt',
  fields: [
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'products',
      required: true,
      unique: true,
      label: 'Товар',
    },
    {
      name: 'path',
      type: 'select',
      required: true,
      label: 'Шлях',
      options: [
        { label: 'Автопередача (API)', value: 'api' },
        { label: 'Файл KeyCRM', value: 'file' },
      ],
    },
    {
      name: 'stage',
      type: 'select',
      required: true,
      defaultValue: 'queued',
      index: true,
      label: 'Етап',
      options: [
        { label: 'У черзі', value: 'queued' },
        { label: 'Запит на створення', value: 'create_requested' },
        { label: 'Картку створено', value: 'created' },
        { label: 'Запит на залишок', value: 'stock_requested' },
        { label: 'Залишок записано', value: 'stock_written' },
        { label: 'Готово', value: 'done' },
        { label: 'Скасовано', value: 'cancelled' },
      ],
    },
    { name: 'stageAt', type: 'date', label: 'Етап змінено' },
    { name: 'keycrmProductId', type: 'number', label: 'ID товару KeyCRM' },
    { name: 'keycrmOfferId', type: 'number', label: 'ID пропозиції KeyCRM' },
    { name: 'sentQuantity', type: 'number', label: 'Надісланий залишок' },
    { name: 'attempts', type: 'number', defaultValue: 0, label: 'Спроб' },
    { name: 'nextAttemptAt', type: 'date', label: 'Наступна спроба' },
    { name: 'firstQueuedAt', type: 'date', label: 'Поставлено в чергу' },
    { name: 'lastError', type: 'text', label: 'Остання помилка' },
    {
      name: 'fileExport',
      type: 'relationship',
      relationTo: 'keycrm-file-exports',
      label: 'Файл KeyCRM',
    },
  ],
}
