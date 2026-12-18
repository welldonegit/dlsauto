import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * One data row of an import table (batch 26, ARCH §4.1–4.4). 26.1 stores what
 * the table says (`sheet`, `rowNumber`, `raw` — header → cell text); the parse,
 * checks, «поточне → нове» and the outcome are filled from 26.2 on.
 */
export const ImportRows: CollectionConfig = {
  slug: 'import-rows',
  labels: { singular: 'Рядок імпорту', plural: 'Рядки імпорту' },
  access: {
    read: isAdminOrManager,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: { group: GROUP.service, hidden: true },
  defaultSort: 'rowNumber',
  fields: [
    {
      name: 'batch',
      type: 'relationship',
      relationTo: 'import-batches',
      required: true,
      index: true,
      label: 'Партія',
    },
    { name: 'sheet', type: 'text', required: true, label: 'Аркуш' },
    // Row number as Excel shows it (1-based, header included).
    { name: 'rowNumber', type: 'number', required: true, label: 'Рядок' },
    // Header → cell text, as read (formulas: the saved value, never computed).
    { name: 'raw', type: 'json', required: true, label: 'Значення' },
    // sha256 of the normalized values + «#k» (§4.2) — 26.2.
    { name: 'rowKey', type: 'text', index: true, label: 'Ключ рядка' },
    {
      name: 'kind',
      type: 'select',
      label: 'Вид',
      options: [
        { label: 'Новий товар', value: 'new' },
        { label: 'Оновлення', value: 'update' },
        { label: 'Пропуск', value: 'skip' },
      ],
    },
    { name: 'data', type: 'json', label: 'Розібрані дані' },
    { name: 'errors', type: 'json', label: 'Помилки' },
    { name: 'warnings', type: 'json', label: 'Попередження' },
    // «Папка з фото» as written and the matched archive folder.
    { name: 'folder', type: 'text', label: 'Папка з фото' },
    { name: 'photoFiles', type: 'json', label: 'Фото в папці' },
    // «можливо, вже імпортовано в партії від …» (§4.4).
    { name: 'similarTo', type: 'json', label: 'Схожі в партіях' },
    { name: 'confirmed', type: 'checkbox', defaultValue: false, label: 'Підтверджено' },
    // «поточне → нове» and the card's updatedAt at preview time (§4.1).
    { name: 'diff', type: 'json', label: 'Зміни' },
    { name: 'diffBaseUpdatedAt', type: 'date', label: 'Картка на момент перегляду' },
    {
      name: 'outcome',
      type: 'select',
      label: 'Результат',
      options: [
        { label: 'Створено', value: 'created' },
        { label: 'Оновлено', value: 'updated' },
        { label: 'Без змін', value: 'unchanged' },
        { label: 'Картку змінено', value: 'changed' },
        { label: 'Помилка', value: 'error' },
      ],
    },
    { name: 'outcomeText', type: 'text', label: 'Пояснення результату' },
    { name: 'product', type: 'relationship', relationTo: 'products', label: 'Товар' },
  ],
}
