import type { CollectionConfig } from 'payload'

import { isAdminOrManager, publishedOrStaff } from '../access'
import { GROUP } from '../groups'

/**
 * Search synonyms (DEV_CONTEXT §4, §7; CATALOG_PLAN Р15). A flat admin dictionary
 * «term → replacement» applied to the query BEFORE parsing/search: «навара» →
 * «Navara», «гур» → «насос ГПК», «приборка» → «панель приладів». Works for every
 * product, including new ones (unlike the per-product `searchKeywords`, which only
 * carries phrases imported from Prom). Starter rows are seeded from the documents;
 * the rest arrives with the Prom `Пошукові_запити` import.
 *
 * `term` is matched case-insensitively as a whole word in the incoming query and
 * swapped for `replacement`. Not localized — the mapping is on raw query tokens
 * (brand names, slang) and is language-agnostic.
 */
export const SearchSynonyms: CollectionConfig = {
  slug: 'search-synonyms',
  labels: { singular: 'Синонім пошуку', plural: 'Синоніми пошуку' },
  access: {
    read: publishedOrStaff,
    create: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdminOrManager,
  },
  admin: {
    useAsTitle: 'term',
    defaultColumns: ['term', 'replacement', 'published'],
    group: GROUP.refs,
    // Р15: the term in a query is replaced before search.
    description:
      'Якщо покупець пише слово по-своєму — сайт замінить його на правильне і тоді шукатиме.',
  },
  fields: [
    {
      name: 'term',
      type: 'text',
      required: true,
      index: true,
      label: 'Слово в запиті',
      admin: { description: 'Як вводять користувачі: «навара», «гур», «приборка».' },
    },
    {
      name: 'replacement',
      type: 'text',
      required: true,
      label: 'На що замінити',
      admin: { description: 'Як правильно: «Navara», «насос ГПК», «панель приладів».' },
    },
    {
      name: 'published',
      type: 'checkbox',
      defaultValue: true,
      label: 'Опубліковано',
      admin: { position: 'sidebar', description: 'Увімкніть, щоб заміна працювала в пошуку.' },
    },
  ],
}
