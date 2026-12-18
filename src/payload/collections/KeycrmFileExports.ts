import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Issued files «Не пов'язані з KeyCRM» (batch 26, path Б, ARCH §12, §17). One
 * row per file: when the fresh reconcile read KeyCRM (`readAt`), who, the
 * optional batch filter and the products whose absence from KeyCRM it
 * confirmed, with the quantity the site will write once KeyCRM has the card.
 * After the file is imported into KeyCRM, the link of such a product writes
 * its initial stock through the API only if the card is new (created after
 * `readAt`) and its stock there is 0/0 (`src/lib/keycrm/new-products.ts`).
 * Written by the server only.
 */
export const KeycrmFileExports: CollectionConfig = {
  slug: 'keycrm-file-exports',
  labels: { singular: "Файл «Не пов'язані з KeyCRM»", plural: "Файли «Не пов'язані з KeyCRM»" },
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
    defaultColumns: ['id', 'readAt', 'author', 'count'],
  },
  defaultSort: '-createdAt',
  fields: [
    { name: 'check', type: 'relationship', relationTo: 'keycrm-checks', label: 'Звірка' },
    { name: 'author', type: 'relationship', relationTo: 'users', label: 'Хто' },
    { name: 'batch', type: 'relationship', relationTo: 'import-batches', label: 'Партія імпорту' },
    {
      // Start of the fresh reconcile that confirmed the absence.
      name: 'readAt',
      type: 'date',
      required: true,
      label: 'Звірено',
    },
    { name: 'count', type: 'number', label: 'Товарів' },
    {
      // [{ id, sku, quantity }] — products confirmed absent from KeyCRM.
      name: 'items',
      type: 'json',
      label: 'Товари',
    },
  ],
}
