import { describe, expect, it } from 'vitest'

import { splitLexicalSections, type LexRoot } from '@/components/ui/RichText'

import { parseLegalMarkdown, type LexNode } from './markdown'
import { LEGAL_SLUGS, loadLegalPages, seedLegalPages, type LegalPageData } from './pages'

const kids = (n: LexNode) => (n.children as LexNode[]) ?? []

describe('parseLegalMarkdown', () => {
  const md = [
    '# Публічна оферта',
    '',
    'Вступ, рядок один',
    'і рядок два.',
    '',
    '## 1. Терміни',
    '',
    '- **Продавець** — особа;',
    '- друге.',
    '',
    '2.1. Пункт, а не список.',
    '',
    '### Нова пошта',
    '',
    '1. Перший крок.',
    '2. Другий крок.',
    '',
    'Див. сторінку «Доставка та оплата».',
  ].join('\n')

  const r = parseLegalMarkdown(md, { 'Доставка та оплата': '/delivery' })
  const body = r.content.root.children

  it('takes the # line as the title, not as body', () => {
    expect(r.title).toBe('Публічна оферта')
    expect(body[0].type).toBe('paragraph')
  })

  it('joins wrapped lines into one paragraph and uses it as the intro', () => {
    expect(r.intro).toBe('Вступ, рядок один і рядок два.')
  })

  it('maps ## / ### to h2 / h3', () => {
    expect(body[1]).toMatchObject({ type: 'heading', tag: 'h2' })
    expect(body[4]).toMatchObject({ type: 'heading', tag: 'h3' })
  })

  it('bullet list with bold, numbered clause stays a paragraph, ordered list', () => {
    expect(body[2]).toMatchObject({ type: 'list', listType: 'bullet', tag: 'ul' })
    expect(kids(kids(body[2])[0])[0]).toMatchObject({ text: 'Продавець', format: 1 })
    expect(body[3].type).toBe('paragraph')
    expect(kids(body[3])[0].text).toBe('2.1. Пункт, а не список.')
    expect(body[5]).toMatchObject({ type: 'list', listType: 'number', tag: 'ol', start: 1 })
    expect(kids(body[5])).toHaveLength(2)
  })

  it('links the given phrase, text unchanged', () => {
    const p = kids(body[6])
    expect(p.map((n) => n.type)).toEqual(['text', 'link', 'text'])
    expect(p[1]).toMatchObject({ fields: { url: '/delivery' } })
    expect(kids(p[1])[0].text).toBe('Доставка та оплата')
    expect(p[2].text).toBe('».')
  })

  it('sections split at each h2 for LegalPage', () => {
    const sections = splitLexicalSections(r.content as unknown as LexRoot)
    expect(sections.map((s) => s.title)).toEqual([null, '1. Терміни'])
  })

  it('refuses markup the block cannot show', () => {
    expect(() => parseLegalMarkdown('# T\n\n> цитата')).toThrow(/unsupported/)
    expect(() => parseLegalMarkdown('# T\n\nтекст [посилання](https://x)')).toThrow(/unsupported/)
    expect(() => parseLegalMarkdown('# T\n\n- пункт\n  - вкладений')).toThrow(/unsupported/)
    expect(() => parseLegalMarkdown('без заголовка')).toThrow(/title/)
  })
})

describe('scripts/seed/legal', () => {
  const pages = loadLegalPages()

  it('all four files parse, one h1 each (title) and no h1 in the body', () => {
    expect(pages.map((p) => p.slug)).toEqual(['oferta', 'policy', 'delivery', 'warranty'])
    for (const p of pages) {
      expect(p.title).toBeTruthy()
      expect(p.seoDescription.length).toBeGreaterThan(50)
      expect(p.seoDescription.length).toBeLessThanOrEqual(155)
      const tags = p.layout[0].content.root.children
        .filter((n) => n.type === 'heading')
        .map((n) => n.tag)
      expect(tags.every((t) => t === 'h2' || t === 'h3')).toBe(true)
    }
    expect(pages[0].title).toBe('Публічна оферта')
  })

  it('the Оферта links the two page names', () => {
    const json = JSON.stringify(pages[0].layout)
    expect(json).toContain('"url":"/delivery"')
    expect(json).toContain('"url":"/warranty"')
    expect(json).toContain('"url":"/policy"')
    const headings = pages[0].layout[0].content.root.children.filter((n) => n.type === 'heading')
    expect(JSON.stringify(headings)).not.toContain('"type":"link"')
  })
})

describe('seedLegalPages', () => {
  const page = (slug: string): LegalPageData => ({
    slug,
    title: slug,
    layout: [{ blockType: 'richText', content: { root: { type: 'root', children: [] } } }],
    seoDescription: '',
    published: true,
  })
  const pages = LEGAL_SLUGS.map(page)

  function fakeDb(existing: Record<string, number>) {
    const calls: string[] = []
    return {
      calls,
      deps: {
        findBySlug: async (slug: string) => {
          calls.push(`find:${slug}`)
          return existing[slug] ?? null
        },
        create: async (d: LegalPageData) => calls.push(`create:${d.slug}`),
        update: async (id: number, d: LegalPageData) => calls.push(`update:${id}:${d.slug}`),
      },
    }
  }

  it('dry run plans create/overwrite and writes nothing', async () => {
    const db = fakeDb({ oferta: 1, policy: 2 })
    const plan = await seedLegalPages(pages, db.deps, { write: false })
    expect(plan.map((p) => `${p.slug}:${p.action}`)).toEqual([
      'oferta:overwrite',
      'policy:overwrite',
      'delivery:create',
      'warranty:create',
    ])
    expect(db.calls.every((c) => c.startsWith('find:'))).toBe(true)
  })

  it('--write touches only the four legal slugs', async () => {
    const db = fakeDb({ oferta: 1, policy: 2, home: 3, about: 4 })
    await seedLegalPages(pages, db.deps, { write: true })
    expect(db.calls.filter((c) => !c.startsWith('find:'))).toEqual([
      'update:1:oferta',
      'update:2:policy',
      'create:delivery',
      'create:warranty',
    ])
    expect(db.calls.some((c) => /home|about|:3:|:4:/.test(c))).toBe(false)
  })

  it('refuses any other page', async () => {
    const db = fakeDb({})
    await expect(seedLegalPages([page('about')], db.deps, { write: true })).rejects.toThrow()
  })
})
