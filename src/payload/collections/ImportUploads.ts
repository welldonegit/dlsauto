import type { CollectionConfig } from 'payload'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * One file of an import batch — the table or a photo archive (batch 26, ARCH
 * §4.1, §5). Uploaded in parts (`PUT /api/product-import/uploads/<id>?offset=N`)
 * into `IMPORT_DIR/<batch>/`; the progress (`receivedBytes`) lives here, so a
 * closed page resumes after the same file is picked again (`fingerprint`).
 * When all bytes are in, the worker checks the file (`received → checking →
 * complete | rejected`): the archive catalog (§8, §9) or the table rows.
 */
export const IMPORT_UPLOAD_STATES = [
  'uploading',
  'received',
  'checking',
  'complete',
  'rejected',
] as const
export type ImportUploadState = (typeof IMPORT_UPLOAD_STATES)[number]

export const ImportUploads: CollectionConfig = {
  slug: 'import-uploads',
  labels: { singular: 'Файл імпорту', plural: 'Файли імпорту' },
  access: {
    read: isAdminOrManager,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: { group: GROUP.service, hidden: true, useAsTitle: 'fileName' },
  fields: [
    {
      name: 'batch',
      type: 'relationship',
      relationTo: 'import-batches',
      required: true,
      index: true,
      label: 'Партія',
    },
    {
      name: 'kind',
      type: 'select',
      required: true,
      label: 'Вид',
      options: [
        { label: 'Таблиця', value: 'table' },
        { label: 'Архів з фото', value: 'archive' },
      ],
    },
    { name: 'fileName', type: 'text', required: true, label: 'Імʼя файлу' },
    { name: 'size', type: 'number', required: true, label: 'Розмір, байт' },
    // File.lastModified of the browser — part of the fingerprint.
    { name: 'lastModified', type: 'number', label: 'Змінено (браузер)' },
    // sha256 of the first 4 MB (browser) — «the same file» on resume.
    { name: 'headSha256', type: 'text', label: 'Відбиток початку' },
    { name: 'receivedBytes', type: 'number', defaultValue: 0, label: 'Прийнято, байт' },
    // Full sha256, counted by the worker when all bytes are in.
    { name: 'sha256', type: 'text', label: 'sha256' },
    {
      name: 'state',
      type: 'select',
      required: true,
      defaultValue: 'uploading',
      index: true,
      label: 'Стан',
      options: [
        { label: 'Завантажується', value: 'uploading' },
        { label: 'Отримано', value: 'received' },
        { label: 'Перевіряється', value: 'checking' },
        { label: 'Готово', value: 'complete' },
        { label: 'Відхилено', value: 'rejected' },
      ],
    },
    { name: 'rejectReason', type: 'text', label: 'Причина відмови' },
    { name: 'checkStartedAt', type: 'date', label: 'Перевірка почалась' },
    // Archive: folders → photos, skipped entries (§8); table: sheets and template.
    { name: 'catalog', type: 'json', label: 'Зміст' },
    { name: 'entries', type: 'number', label: 'Записів в архіві' },
    { name: 'unpackedBytes', type: 'number', label: 'Після розпакування, байт' },
    // The bytes were removed from IMPORT_DIR (cancel, rejection, clean-up).
    { name: 'fileRemoved', type: 'checkbox', defaultValue: false, label: 'Файл видалено' },
  ],
}
