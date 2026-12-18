import type { GlobalConfig } from 'payload'

import { anyone, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * «Вакансії» page texts and photos (STAGE_VACANCIES, owner 08.12: editorial text
 * in Payload). The first screen (photo, H1, intro), the «Чому з нами працюють»
 * band (heading, photo, reasons — the last card is the dark one, as in the
 * export), the list heading and the no-vacancies text. Button labels are UI
 * strings (i18n dictionary); the vacancies themselves are the `vacancies`
 * collection. Localized; an empty ru falls back to uk.
 */
export const VacanciesPage: GlobalConfig = {
  slug: 'vacanciesPage',
  label: 'Сторінка «Вакансії»',
  access: { read: anyone, update: isAdminOrManager },
  admin: { group: GROUP.content },
  fields: [
    {
      type: 'collapsible',
      label: 'Перший екран',
      fields: [
        { name: 'heading', type: 'text', localized: true, label: 'Головний заголовок сторінки' },
        { name: 'intro', type: 'textarea', localized: true, label: 'Текст' },
        { name: 'heroImage', type: 'upload', relationTo: 'media', label: 'Фото' },
      ],
    },
    {
      type: 'collapsible',
      label: 'Чому з нами працюють',
      fields: [
        { name: 'whyHeading', type: 'text', localized: true, label: 'Заголовок' },
        { name: 'whyImage', type: 'upload', relationTo: 'media', label: 'Фото' },
        {
          name: 'reasons',
          type: 'array',
          label: 'Картки',
          labels: { singular: 'Картка', plural: 'Картки' },
          admin: { description: 'Остання картка — темна.' },
          fields: [
            { name: 'title', type: 'text', required: true, localized: true, label: 'Заголовок' },
            { name: 'text', type: 'textarea', localized: true, label: 'Текст' },
          ],
        },
      ],
    },
    {
      type: 'collapsible',
      label: 'Відкриті вакансії',
      fields: [
        { name: 'listHeading', type: 'text', localized: true, label: 'Заголовок' },
        {
          name: 'emptyText',
          type: 'textarea',
          localized: true,
          label: 'Текст, коли вакансій немає',
        },
      ],
    },
  ],
}
