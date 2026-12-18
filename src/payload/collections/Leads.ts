import type { CollectionConfig } from 'payload'

import { isAdmin, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Leads (DEV_CONTEXT §4): form submissions — callback, ask-about-part, sto,
 * buyout, car-order, vacancy.
 * Created by the site forms through the `submitLead` server action
 * (src/lib/leads); read by staff. UTM captured first-touch.
 */
export const Leads: CollectionConfig = {
  slug: 'leads',
  labels: { singular: 'Заявка', plural: 'Заявки' },
  access: {
    // Public submissions go only through the `submitLead` server action (validation,
    // bot trap, repeat check, rate limit — STAGE_LEADS); REST create is staff-only.
    create: isAdminOrManager,
    read: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdmin,
  },
  // Admin list (STAGE_LEADS §4): type, name, phone, product, date — newest first.
  defaultSort: '-createdAt',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['type', 'name', 'phone', 'product', 'createdAt'],
    group: GROUP.daily,
  },
  fields: [
    {
      name: 'type',
      type: 'select',
      required: true,
      label: 'Тип заявки',
      options: [
        { label: 'Замовити дзвінок', value: 'callback' },
        { label: 'Запитати про деталь', value: 'ask-about-part' },
        { label: 'СТО', value: 'sto' },
        { label: 'Викуп авто', value: 'buyout' },
        { label: 'Пригін авто', value: 'car-order' },
        { label: 'Відгук на вакансію', value: 'vacancy' },
      ],
    },
    {
      type: 'row',
      fields: [
        { name: 'name', type: 'text', label: 'Імʼя' },
        { name: 'phone', type: 'text', required: true, label: 'Телефон' },
      ],
    },
    { name: 'message', type: 'textarea', label: 'Повідомлення' },
    {
      // Up to 3 photos from «Запитати про деталь» — staff-only `lead-photos`,
      // never public media (STAGE_FORMS_24B).
      name: 'photo',
      type: 'upload',
      relationTo: 'lead-photos',
      hasMany: true,
      maxRows: 3,
      label: 'Фото',
      admin: { readOnly: true },
    },
    { name: 'product', type: 'relationship', relationTo: 'products', label: 'Товар' },
    {
      name: 'utm',
      type: 'group',
      label: 'Звідки прийшов покупець (UTM)',
      fields: [
        { name: 'source', type: 'text', label: 'Джерело' },
        { name: 'medium', type: 'text', label: 'Канал' },
        { name: 'campaign', type: 'text', label: 'Кампанія' },
        { name: 'content', type: 'text', label: 'Оголошення' },
        { name: 'term', type: 'text', label: 'Ключове слово' },
      ],
    },
  ],
}
