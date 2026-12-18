import type { CollectionConfig } from 'payload'

import { anyone, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Donors (DEV_CONTEXT §4, CATALOG_PLAN §10) — the physical car parts were taken
 * from. Key is model + `label` ("№ авто"), unique across the whole yard (Р41).
 * Year and mileage are optional (kept once per car). Created automatically on
 * product import / creation; in admin an operator can rename, merge, split,
 * add a photo. `partsInStock` is computed in the data layer, not stored.
 * Not localized. Publicly readable — the "Ще з цього авто" donor card is public.
 */
export const Donors: CollectionConfig = {
  slug: 'donors',
  labels: { singular: 'Донор (авто)', plural: 'Донори (авто)' },
  access: {
    read: anyone,
    create: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdminOrManager,
  },
  admin: {
    useAsTitle: 'label',
    defaultColumns: ['label', 'model', 'year', 'mileage'],
    group: GROUP.refs,
    // Owner 18.12 (STAGE_ADMIN_SIMPLE): in the menu for admins only. The «Донор»
    // field of a product is unaffected — its picker reads the API, not this route.
    hidden: ({ user }) => user?.role !== 'admin',
    description: 'Машини, з яких знято деталі. «№ авто» не повторюється.',
  },
  fields: [
    {
      name: 'label',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      label: '№ авто',
      admin: { description: 'Номер, за яким розрізняють машини. Двох однакових бути не може.' },
    },
    { name: 'model', type: 'relationship', relationTo: 'models', required: true, label: 'Модель' },
    {
      type: 'row',
      fields: [
        { name: 'year', type: 'number', label: 'Рік' },
        { name: 'mileage', type: 'number', label: 'Пробіг, км' },
      ],
    },
    { name: 'photo', type: 'upload', relationTo: 'media', label: 'Фото авто' },
    { name: 'notes', type: 'textarea', label: 'Примітки' },
  ],
}
