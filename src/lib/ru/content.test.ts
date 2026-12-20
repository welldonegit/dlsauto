import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  buildLocaleData,
  getAt,
  planContentDoc,
  planContentRevert,
  placeholders,
  samePlaceholders,
  type ContentDocFile,
  type FieldLike,
} from './content'

const fields: FieldLike[] = [
  { name: 'id', type: 'number' },
  { name: 'title', type: 'text', localized: true, required: true },
  { name: 'slug', type: 'text' },
  { name: 'note', type: 'textarea', localized: true },
  {
    name: 'layout',
    type: 'blocks',
    blocks: [
      {
        slug: 'faq',
        fields: [
          { name: 'heading', type: 'text', localized: true },
          { name: 'limit', type: 'number' },
          {
            name: 'items',
            type: 'array',
            fields: [
              { name: 'q', type: 'text', localized: true, required: true },
              { name: 'a', type: 'textarea', localized: true },
            ],
          },
        ],
      },
    ],
  },
  {
    name: 'delivery',
    type: 'group',
    fields: [
      { name: 'tpl', type: 'text', localized: true },
      { name: 'days', type: 'number' },
    ],
  },
  { name: 'updatedAt', type: 'date' },
]

const uk = {
  id: 7,
  title: 'Часті питання',
  slug: 'faq',
  note: 'Примітка',
  layout: [
    {
      id: 'b1',
      blockType: 'faq',
      heading: 'Питання',
      limit: 5,
      items: [
        { id: 'r1', q: 'Як?', a: 'Так.' },
        { id: 'r2', q: 'Коли?', a: null },
      ],
    },
  ],
  delivery: { tpl: 'Гарантія {days} днів', days: 14 },
  updatedAt: '2026-12-20',
}
const ru = {
  id: 7,
  title: null,
  slug: 'faq',
  note: null,
  layout: [
    {
      id: 'b1',
      blockType: 'faq',
      heading: null,
      limit: 5,
      items: [
        { id: 'r1', q: null, a: null },
        { id: 'r2', q: null, a: null },
      ],
    },
  ],
  delivery: { tpl: null, days: 14 },
}

const file: ContentDocFile = {
  target: { collection: 'pages', id: 7, slug: 'faq' },
  fields: [
    { path: 'title', uk: 'Часті питання', ru: 'Частые вопросы' },
    { path: 'layout.b1.items.r1.q', uk: 'Як?', ru: 'Как?' },
    { path: 'delivery.tpl', uk: 'Гарантія {days} днів', ru: 'Гарантия {days} дней' },
  ],
}

describe('placeholders', () => {
  it('compares the set of {…} with repeats, order-free', () => {
    expect(placeholders('{a} та {b} {a}')).toEqual(['{a}', '{a}', '{b}'])
    expect(samePlaceholders('Гарантія {days} днів', 'Гарантия {days} дней')).toBe(true)
    expect(samePlaceholders('{name} · {sku}', '{sku} — {name}')).toBe(true)
    expect(samePlaceholders('Гарантія {days} днів', 'Гарантия {day} дней')).toBe(false)
    expect(samePlaceholders('{a} {a}', '{a}')).toBe(false)
  })

  it('a translation that loses a placeholder is skipped, never written', () => {
    const bad: ContentDocFile = {
      ...file,
      fields: [{ path: 'delivery.tpl', uk: 'Гарантія {days} днів', ru: 'Гарантия 14 дней' }],
    }
    const p = planContentDoc(bad, uk, ru)
    expect(p.changes).toEqual([])
    expect(p.skipped).toEqual([
      { path: 'delivery.tpl', reason: 'placeholders', ukNow: uk.delivery.tpl },
    ])
  })
})

describe('planContentDoc', () => {
  it('plans the ru of every field whose uk is the one of the file', () => {
    const p = planContentDoc(file, uk, ru)
    expect(p.changes.map((c) => [c.path, c.from, c.to])).toEqual([
      ['title', null, 'Частые вопросы'],
      ['layout.b1.items.r1.q', null, 'Как?'],
      ['delivery.tpl', null, 'Гарантия {days} дней'],
    ])
    expect(p.skipped).toEqual([])
  })

  it('a field whose uk changed on the site is skipped («нужен новый перевод»)', () => {
    const edited = { ...uk, title: 'Питання та відповіді' }
    const p = planContentDoc(file, edited, ru)
    expect(p.skipped).toEqual([
      { path: 'title', reason: 'uk-changed', ukNow: 'Питання та відповіді' },
    ])
    expect(p.changes.map((c) => c.path)).not.toContain('title')
  })

  it('a row that is gone from uk is skipped too', () => {
    const noRow = { ...uk, layout: [{ ...uk.layout[0], items: [uk.layout[0].items[1]] }] }
    const p = planContentDoc(file, noRow, ru)
    expect(p.skipped.map((s) => s.path)).toEqual(['layout.b1.items.r1.q'])
  })

  it('a ru that is already the translation is not planned again', () => {
    const done = { ...ru, title: 'Частые вопросы' }
    const p = planContentDoc(file, uk, done)
    expect(p.same).toBe(1)
    expect(p.changes.map((c) => c.path)).not.toContain('title')
  })
})

describe('buildLocaleData', () => {
  it('uk document with the ru values; row ids, block types and shared values kept', () => {
    const expectMap = new Map<string, unknown>()
    const set = new Map<string, unknown>([
      ['title', 'Частые вопросы'],
      ['layout.b1.items.r1.q', 'Как?'],
    ])
    const data = buildLocaleData(fields, uk, ru, set, expectMap)
    expect(data).toEqual({
      title: 'Частые вопросы',
      slug: 'faq',
      note: null,
      layout: [
        {
          id: 'b1',
          blockType: 'faq',
          heading: null,
          limit: 5,
          items: [
            { id: 'r1', q: 'Как?', a: null },
            // required with no ru → the uk value (Payload refuses an empty one)
            { id: 'r2', q: 'Коли?', a: null },
          ],
        },
      ],
      delivery: { tpl: null, days: 14 },
    })
    expect([...expectMap]).toEqual([
      ['title', 'Частые вопросы'],
      ['layout.b1.items.r1.q', 'Как?'],
    ])
  })

  it('an empty «було» of a required field goes back as the uk value, of others as empty', () => {
    const expectMap = new Map<string, unknown>()
    const data = buildLocaleData(
      fields,
      uk,
      { ...ru, title: 'Частые вопросы', note: 'Примечание' },
      new Map<string, unknown>([
        ['title', null],
        ['note', null],
      ]),
      expectMap,
    )
    expect(data.title).toBe('Часті питання')
    expect(data.note).toBeNull()
    expect(expectMap.get('title')).toBe('Часті питання')
  })
})

describe('planContentRevert', () => {
  const changes = [
    { path: 'title', from: 'Старое', to: 'Частые вопросы' },
    { path: 'layout.b1.items.r1.q', from: null, to: 'Как?' },
  ]
  it('puts back exactly «було» where the value is still «стало»', () => {
    const now = {
      ...ru,
      title: 'Частые вопросы',
      layout: [{ ...ru.layout[0], items: [{ id: 'r1', q: 'Как?' }] }],
    }
    const r = planContentRevert(changes, now)
    expect([...r.set]).toEqual([
      ['title', 'Старое'],
      ['layout.b1.items.r1.q', null],
    ])
  })
  it('a later edit by a person wins', () => {
    const now = { ...ru, title: 'Вопросы (правка)' }
    expect([...planContentRevert(changes, now).set]).toEqual([])
  })
})

describe('getAt', () => {
  it('walks object keys and array rows by id', () => {
    expect(getAt(uk, 'layout.b1.items.r2.q')).toBe('Коли?')
    expect(getAt(uk, 'layout.nope.heading')).toBeUndefined()
  })
})

describe('translation files scripts/seed/ru/content', () => {
  const dir = path.join(process.cwd(), 'scripts', 'seed', 'ru', 'content')
  const docs = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as ContentDocFile[])
  // The JSON files hold texts only (rich text comes from the legal .md files).
  const all = docs.flatMap((d) =>
    d.fields.map((f) => ({ path: f.path, uk: String(f.uk), ru: String(f.ru), doc: d.target })),
  )
  // Invisible characters the uk keeps lines together with (nbsp, word joiner).
  const glue = (s: string) => [...s].filter((c) => c === '\u{a0}' || c === '\u{2060}').length

  it('has fields', () => expect(all.length).toBeGreaterThan(200))
  it.each(all.map((f) => [`${JSON.stringify(f.doc)} ${f.path}`, f] as const))(
    '%s: placeholders, line breaks, nbsp kept; no Ukrainian letters',
    (_name, f) => {
      expect(placeholders(f.ru)).toEqual(placeholders(f.uk))
      expect(f.ru.split('\n').length).toBe(f.uk.split('\n').length)
      expect(glue(f.ru)).toBe(glue(f.uk))
      expect(f.ru).not.toMatch(/[іїєґІЇЄҐ]/)
    },
  )
})
