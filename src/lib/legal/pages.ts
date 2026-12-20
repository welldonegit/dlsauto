import { readFileSync } from 'node:fs'
import path from 'node:path'

import { clamp, DESC_MAX } from '@/lib/seo/templates'

import { parseLegalMarkdown, type LegalLinks, type LexDoc } from './markdown'

/**
 * The four text pages on the legal template (STAGE_LEGAL_TEXTS, owner 09.12).
 * One source of the texts: scripts/seed/legal/*.md — read by `db:seed` and by
 * `seed:legal`. Slugs = the site addresses (owner 09.12: /delivery, /warranty
 * next to the existing /oferta, /policy).
 */

export const LEGAL_DIR = path.join('scripts', 'seed', 'legal')

export type LegalPageSource = {
  slug: string
  file: string
  links?: LegalLinks
  /** ru translation next to the uk file (STAGE_RU_2); its links lead to /ru/… */
  ruFile: string
  ruLinks?: LegalLinks
}

export type LegalLocale = 'uk' | 'ru'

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
    ruFile: 'oferta.ru.md',
    // Same phrases in the ru text; the site serves ru under /ru (RichText keeps
    // the href as written — no storefront change, STAGE_RU_2).
    ruLinks: {
      'Доставка и оплата': '/ru/delivery',
      'Гарантия и возврат': '/ru/warranty',
      'Политике конфиденциальности': '/ru/policy',
    },
  },
  {
    slug: 'policy',
    file: 'polityka-konfidentsiinosti.md',
    ruFile: 'polityka-konfidentsiinosti.ru.md',
  },
  { slug: 'delivery', file: 'dostavka-ta-oplata.md', ruFile: 'dostavka-ta-oplata.ru.md' },
  {
    slug: 'warranty',
    file: 'garantiia-ta-povernennia.md',
    ruFile: 'garantiia-ta-povernennia.ru.md',
  },
]

export const LEGAL_SLUGS: readonly string[] = LEGAL_PAGES.map((p) => p.slug)

/** Data of one page in one locale: title, the single richText block, meta description. */
export type LegalPageData = {
  slug: string
  title: string
  layout: [{ id?: string; blockType: 'richText'; content: LexDoc }]
  seoDescription: string
  published: true
}

export function legalPageData(
  source: LegalPageSource,
  md: string,
  locale: LegalLocale = 'uk',
): LegalPageData {
  const parsed = parseLegalMarkdown(md, locale === 'ru' ? source.ruLinks : source.links)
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
export function loadLegalPages(root = process.cwd(), locale: LegalLocale = 'uk'): LegalPageData[] {
  return LEGAL_PAGES.map((p) =>
    legalPageData(
      p,
      readFileSync(path.join(root, LEGAL_DIR, locale === 'ru' ? p.ruFile : p.file), 'utf8'),
      locale,
    ),
  )
}

/**
 * The ru fields of one legal page for `apply:ru-content` (STAGE_RU_2): title,
 * meta description and the text of its richText block (`blockId` — the row id
 * of that block on the site); `uk` — what the uk file gives, so a page whose uk
 * was edited since is skipped («нужен новый перевод»).
 */
export function legalRuFields(
  source: LegalPageSource,
  blockId: string,
  root = process.cwd(),
): { path: string; uk: unknown; ru: unknown }[] {
  const read = (f: string) => readFileSync(path.join(root, LEGAL_DIR, f), 'utf8')
  const uk = legalPageData(source, read(source.file), 'uk')
  const ru = legalPageData(source, read(source.ruFile), 'ru')
  return [
    { path: 'title', uk: uk.title, ru: ru.title },
    { path: 'seoDescription', uk: uk.seoDescription, ru: ru.seoDescription },
    { path: `layout.${blockId}.content`, uk: uk.layout[0].content, ru: ru.layout[0].content },
  ]
}

export type LegalSeedDeps = {
  /**
   * The page with this slug and the row id of its richText block, or null. The
   * uk overwrite keeps that id: a new row would drop the ru text of the block
   * (STAGE_RU_2, owner 20.12).
   */
  findBySlug: (slug: string) => Promise<{ id: number; blockId: string | null } | null>
  create: (data: LegalPageData) => Promise<unknown>
  update: (id: number, data: LegalPageData) => Promise<unknown>
}

export type LegalSeedPlan = { slug: string; title: string; action: 'create' | 'overwrite' }[]

/**
 * Plan (and with `write`, apply) the four pages: missing → create, existing →
 * overwrite title, text and description (uk), keeping the row id of the text
 * block (its ru stays). Touches nothing but these slugs. ru is not written here.
 */
export async function seedLegalPages(
  pages: LegalPageData[],
  deps: LegalSeedDeps,
  { write }: { write: boolean },
): Promise<LegalSeedPlan> {
  const plan: LegalSeedPlan = []
  for (const data of pages) {
    if (!LEGAL_SLUGS.includes(data.slug)) throw new Error(`not a legal page: ${data.slug}`)
    const found = await deps.findBySlug(data.slug)
    plan.push({ slug: data.slug, title: data.title, action: found ? 'overwrite' : 'create' })
    if (!write) continue
    if (!found) await deps.create(data)
    else
      await deps.update(found.id, {
        ...data,
        layout: [{ ...data.layout[0], ...(found.blockId ? { id: found.blockId } : {}) }],
      })
  }
  return plan
}
