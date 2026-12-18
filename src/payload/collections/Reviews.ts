import type { CollectionConfig } from 'payload'

import { isAdmin, isAdminOrManager, isAdminOrManagerField } from '../access'
import { GROUP } from '../groups'

/**
 * Reviews (DEV_CONTEXT §4): author, rating 1–5, text, photo (opt), product
 * (opt), published (moderation). The average is computed over published reviews
 * in the data layer. Submitted from the site through the `submitReview` server
 * action (STAGE_FORMS_24B: validation, bot trap, repeat, rate limit) as
 * unpublished; moderated by staff. REST create is staff-only, as for leads.
 * `phone` — optional, staff-only (field access; the data layer strips it too).
 */
export const Reviews: CollectionConfig = {
  slug: 'reviews',
  labels: { singular: 'Відгук', plural: 'Відгуки' },
  access: {
    // Public reviews go only through `submitReview` (always unpublished).
    create: isAdminOrManager,
    read: ({ req: { user } }) => (user ? true : { published: { equals: true } }),
    update: isAdminOrManager,
    delete: isAdmin,
  },
  admin: {
    useAsTitle: 'author',
    defaultColumns: ['author', 'rating', 'product', 'published', 'createdAt'],
    group: GROUP.daily,
  },
  fields: [
    {
      type: 'row',
      fields: [
        { name: 'author', type: 'text', required: true, label: 'Автор' },
        {
          name: 'rating',
          type: 'number',
          required: true,
          min: 1,
          max: 5,
          label: 'Оцінка (1–5)',
        },
      ],
    },
    { name: 'text', type: 'textarea', required: true, label: 'Текст' },
    {
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
      label: 'Фото (необовʼязково)',
      admin: {
        description:
          'Фото деталі від покупця. На сайті — маленьке, збільшується по кліку. Можна не додавати.',
      },
    },
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'products',
      label: 'Товар (необовʼязково)',
    },
    {
      // Author's phone from the site form (optional). Never published: REST/GraphQL
      // hide it from guests (field access), the data layer drops it for pages.
      name: 'phone',
      type: 'text',
      label: 'Телефон автора (не публікується)',
      access: { read: isAdminOrManagerField },
      admin: { position: 'sidebar' },
    },
    {
      name: 'published',
      type: 'checkbox',
      defaultValue: false,
      label: 'Опубліковано (пройшов модерацію)',
      admin: {
        position: 'sidebar',
        description: 'Відгуки з сайту приходять вимкненими. Прочитайте й увімкніть, щоб показати.',
      },
    },
  ],
}
