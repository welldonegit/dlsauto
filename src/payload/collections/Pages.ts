import type { CollectionConfig } from 'payload'

import { isAdmin, publishedOrStaff } from '../access'
import { pageBlocks, pageBlocksFilter } from '../blocks'
import { publishedField, seoFields, slugField } from '../fields'
import { GROUP } from '../groups'

/**
 * Pages (DEV_CONTEXT §4): block-composed content for the homepage, about,
 * contacts, offer, policy and 404. Each block is optional and drag-and-drop
 * ordered; an empty block is not rendered. Localized: title, block text, seo*.
 */
export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Сторінка', plural: 'Сторінки' },
  access: { read: publishedOrStaff, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'published'],
    group: GROUP.content,
  },
  fields: [
    {
      // «Контакти» is built in code from Settings and Pickup points
      // (`contacts/page.tsx`); this document's blocks and SEO do not reach it.
      name: 'contactsSourceNote',
      type: 'ui',
      admin: {
        condition: (data) => data?.slug === 'contacts',
        components: {
          Field: {
            path: '/payload/components/AdminNote#AdminNote',
            clientProps: {
              text: 'Сторінку «Контакти» на сайті складають з «Налаштувань» → вкладка «Контакти» (телефони, месенджери, підписи каналів) і з «Пунктів видачі» (адреса, графік, карта). Блоки, назва й SEO цього запису на сайт не впливають — змінюйте дані там.',
            },
          },
        },
      },
    },
    { name: 'title', type: 'text', required: true, localized: true, label: 'Назва сторінки' },
    slugField('title'),
    {
      name: 'layout',
      type: 'blocks',
      label: 'Блоки',
      // Row name and the «Додати Блок» button (Payload showed «Додати Layout»).
      labels: { singular: 'Блок', plural: 'Блоки' },
      blocks: pageBlocks,
      filterOptions: pageBlocksFilter,
      admin: {
        description: 'Порядок змінюйте перетягуванням. Порожній блок на сайті не показується.',
      },
    },
    seoFields(),
    publishedField,
  ],
}
