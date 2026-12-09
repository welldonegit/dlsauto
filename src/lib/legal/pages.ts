import { readFileSync } from 'node:fs'
import path from 'node:path'

import { clamp, DESC_MAX } from '@/lib/seo/templates'

import { parseLegalMarkdown, type LegalLinks, type LexDoc } from './markdown'

/**
 * The four text pages on the legal template (STAGE_LEGAL_TEXTS, owner 09.12).
 * One source of the texts: docs/content/legal/*.md — read by `db:seed` and by
 * `seed:legal`. Slugs = the site addresses (owner 09.12: /delivery, /warranty
 * next to the existing /oferta, /policy).
 */

export const LEGAL_DIR = path.join('docs', 'content', 'legal')

export type LegalPageSource = { slug: string; file: string; links?: LegalLinks }

export const LEGAL_PAGES: readonly LegalPageSource[] = [
  {
    slug: 'oferta',
    file: 'oferta.md',
    // The page names inside the Оферта link to their pages (prompt step 2.5;
    // «Політиці конфіденційності» in 9.2 — owner 09.12).
    links: {
      'Доставка та оплата': '/delivery',
      'Гарантія та повернення': '/warranty',
      'Політиці конфіденційності': '/policy',
    },
  },
  { slug: 'policy', file: 'polityka-konfidentsiinosti.md' },
  { slug: 'delivery', file: 'dostavka-ta-oplata.md' },
  { slug: 'warranty', file: 'garantiia-ta-povernennia.md' },
]

export const LEGAL_SLUGS: readonly string[] = LEGAL_PAGES.map((p) => p.slug)

/** uk data of one page: title, the single richText block, meta description. */
export type LegalPageData = {
  slug: string
  title: string
  layout: [{ blockType: 'richText'; content: LexDoc }]
  seoDescription: string
  published: true
}

export function legalPageData(source: LegalPageSource, md: string): LegalPageData {
  const parsed = parseLegalMarkdown(md, source.links)
  return {
    slug: source.slug,
    title: parsed.title,
    layout: [{ blockType: 'richText', content: parsed.content }],
    // The text's own first paragraph — no invented copy, no shared template text.
    seoDescription: clamp(parsed.intro, DESC_MAX),
    published: true,
  }
}

/** Read and parse all four files (cwd = repo root, or /app in the worker image). */
export function loadLegalPages(root = process.cwd()): LegalPageData[] {
  return LEGAL_PAGES.map((p) =>
    legalPageData(p, readFileSync(path.join(root, LEGAL_DIR, p.file), 'utf8')),
  )
}

export type LegalSeedDeps = {
  /** id of the page with this slug, or null. */
  findBySlug: (slug: string) => Promise<number | null>
  create: (data: LegalPageData) => Promise<unknown>
  update: (id: number, data: LegalPageData) => Promise<unknown>
}

export type LegalSeedPlan = { slug: string; title: string; action: 'create' | 'overwrite' }[]

/**
 * Plan (and with `write`, apply) the four pages: missing → create, existing →
 * overwrite title, text and description (uk). Touches nothing but these slugs.
 * ru is not written — it falls back to uk.
 */
export async function seedLegalPages(
  pages: LegalPageData[],
  deps: LegalSeedDeps,
  { write }: { write: boolean },
): Promise<LegalSeedPlan> {
  const plan: LegalSeedPlan = []
  for (const data of pages) {
    if (!LEGAL_SLUGS.includes(data.slug)) throw new Error(`not a legal page: ${data.slug}`)
    const id = await deps.findBySlug(data.slug)
    plan.push({ slug: data.slug, title: data.title, action: id === null ? 'create' : 'overwrite' })
    if (!write) continue
    if (id === null) await deps.create(data)
    else await deps.update(id, data)
  }
  return plan
}
