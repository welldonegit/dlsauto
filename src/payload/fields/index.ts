import type { Field } from 'payload'

import { slugify } from '@/lib/rules'

/**
 * Shared field factories. Slugs are common to both languages (DEV_CONTEXT §4),
 * so the slug field is NOT localized; it is generated from a source field with
 * uk→latin transliteration and may be overridden by hand.
 */
export const slugField = (from = 'name', opts: { unique?: boolean } = {}): Field => ({
  name: 'slug',
  type: 'text',
  index: true,
  unique: opts.unique ?? true,
  label: 'Адреса сторінки',
  admin: {
    position: 'sidebar',
    description: 'Частина посилання на сторінку. Складається з назви сама — можна не заповнювати.',
  },
  hooks: {
    beforeValidate: [
      ({ value, data, originalDoc }) => {
        if (typeof value === 'string' && value.trim()) return slugify(value)
        const source = (data?.[from] ?? originalDoc?.[from]) as string | undefined
        return source ? slugify(source) : value
      },
    ],
  },
})

/** Localized SEO fields (seoTitle / seoDescription) in a collapsible block. */
export const seoFields = (): Field => ({
  type: 'collapsible',
  label: 'Для Google (SEO)',
  admin: { initCollapsed: true },
  fields: [
    {
      name: 'seoTitle',
      type: 'text',
      localized: true,
      label: 'Заголовок для Google',
      admin: { description: 'Можна не заповнювати — заголовок складеться з назви за шаблоном.' },
    },
    {
      name: 'seoDescription',
      type: 'textarea',
      localized: true,
      label: 'Опис для Google',
      admin: {
        description:
          'Короткий текст під заголовком у пошуку. Можна не заповнювати — складеться за шаблоном.',
      },
    },
  ],
})

/** Publish toggle shown in the sidebar. */
export const publishedField: Field = {
  name: 'published',
  type: 'checkbox',
  defaultValue: false,
  label: 'Опубліковано',
  admin: { position: 'sidebar', description: 'Увімкніть, щоб показати на сайті.' },
}
