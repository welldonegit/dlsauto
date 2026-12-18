import type { CollectionConfig } from 'payload'

import { isAdmin, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Shipping dictionary cache (DEV_CONTEXT §4, §6; prompt §Б). Nova Poshta /
 * Delivery city and warehouse lookups are cached here so the checkout
 * autocomplete does not hit the carrier API on every keystroke and keeps working
 * through brief carrier outages. Written by the integration layer
 * (src/integrations/shipping), refreshed nightly by the worker (stage 6). Not a
 * content collection — managers may read, only the system writes; never
 * localized (carrier data is already uk).
 *
 * `key` is `<provider>:<kind>:<normalized>` (e.g. `np:cities:дніпро`,
 * `np:wh:<cityRef>`); `data` holds the ShippingCity[] / ShippingWarehouse[] JSON.
 */
export const ShippingCache: CollectionConfig = {
  slug: 'shipping-cache',
  labels: { singular: 'Кеш доставки', plural: 'Кеш доставки' },
  access: { read: isAdminOrManager, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'key',
    defaultColumns: ['key', 'provider', 'kind', 'fetchedAt'],
    group: GROUP.service,
    description: 'Збережені списки міст і відділень перевізників. Оновлюються самі.',
    hidden: true,
  },
  fields: [
    { name: 'key', type: 'text', required: true, index: true, unique: true, label: 'Ключ' },
    {
      name: 'provider',
      type: 'select',
      label: 'Перевізник',
      options: [
        { label: 'Нова Пошта', value: 'np' },
        { label: 'Delivery', value: 'delivery' },
      ],
    },
    {
      name: 'kind',
      type: 'select',
      label: 'Тип',
      options: [
        { label: 'Міста', value: 'cities' },
        { label: 'Відділення', value: 'warehouses' },
      ],
    },
    { name: 'data', type: 'json', label: 'Дані' },
    { name: 'fetchedAt', type: 'date', label: 'Оновлено' },
  ],
}
