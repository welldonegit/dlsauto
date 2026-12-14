import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { getPayload } from 'payload'

import {
  type LayoutBlock,
  type PlanLine,
  planPageLayout,
  planReviews,
  planSettings,
  planVacancy,
  planWarrantyPage,
  type ReviewDoc,
  type VacancyDoc,
} from '../src/lib/client-1412/apply'
import { LEGAL_DIR, LEGAL_PAGES, legalPageData } from '../src/lib/legal/pages'
import config from '../src/payload.config'
import { SEED_REVIEWS } from './seed/reviews'

/**
 * `pnpm apply:client-1412 [--write]` — the content changes from the client's
 * answers of 14.12 on an existing base (stage), as `db:seed` gives them on a
 * clean one (docs/stages/STAGE_CLIENT_BRIEF_1412_APPLY_PROMPT.md):
 *  а) «Головна», «Про компанію»: banners / cards that open «Пригін авто» — removed;
 *  б) «Головна»: warranty 14 days — hero tile, FAQ, «Переваги» card;
 *  в) «Гарантія та повернення»: the text of scripts/seed/legal (only this page);
 *  г) vacancy «Автослюсар»: «Зарплата» and the pay line;
 *  д) settings: «Соцмережі» TikTok / Telegram, the seed's email cleared;
 *  е) «Про компанію»: «Команда і цех» in place and empty — photo and people
 *     cleared, or the seed's empty block put back (media kept);
 *  ж) reviews written by the seed — unpublished (not deleted).
 * Default is a dry run: prints the plan. `--write` writes it. Each change looks
 * for the previous value; not found (edited by hand) → skipped with a line,
 * nothing else touched. A repeated run changes nothing. Drops the web cache at
 * the end. Run it in the worker container (scripts/ ship in its image).
 */

const MARK: Record<PlanLine['status'], string> = { change: '→', done: '=', skipped: '!' }

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[apply:client-1412] ${m}`)
  const plan: PlanLine[] = []
  const writes: { what: string; run: () => Promise<unknown> }[] = []

  // ---- pages: «Головна», «Про компанію»
  for (const slug of ['home', 'about'] as const) {
    const found = await payload.find({
      collection: 'pages',
      where: { slug: { equals: slug } },
      limit: 1,
      depth: 0,
      locale: 'uk',
      pagination: false,
    })
    const doc = found.docs[0]
    if (!doc) {
      plan.push({ area: `/${slug}`, status: 'skipped', text: 'page not found' })
      continue
    }
    const { lines, layout } = planPageLayout(slug, (doc.layout ?? []) as LayoutBlock[])
    plan.push(...lines)
    if (slug === 'home') {
      // ru is written over uk only where filled; flag an own ru text with the old terms.
      const ru = await payload.findByID({
        collection: 'pages',
        id: doc.id,
        depth: 0,
        locale: 'ru',
        fallbackLocale: false,
      })
      if (/до 60 днів|30 днів|60 днів|30 дней|60 дней/.test(JSON.stringify(ru.layout ?? [])))
        plan.push({
          area: '«Головна»',
          status: 'skipped',
          text: 'ru: own text with 30/60 days — not touched, check in the admin (ru)',
        })
    }
    // Block and row ids are kept → Payload keeps their ru texts.
    if (layout)
      writes.push({
        what: `/${slug} layout`,
        run: () =>
          payload.update({
            collection: 'pages',
            id: doc.id,
            locale: 'uk',
            data: { layout: layout as never },
          }),
      })
  }

  // ---- «Гарантія та повернення»
  const source = LEGAL_PAGES.find((p) => p.slug === 'warranty')
  if (!source) throw new Error('warranty is not a legal page')
  const after = legalPageData(source, readFileSync(path.join(LEGAL_DIR, source.file), 'utf8'))
  const before = legalPageData(
    source,
    readFileSync(
      path.join('scripts', 'seed', 'client-1412', 'garantiia-ta-povernennia.before.md'),
      'utf8',
    ),
  )
  const wDoc = (
    await payload.find({
      collection: 'pages',
      where: { slug: { equals: 'warranty' } },
      limit: 1,
      depth: 0,
      locale: 'uk',
      pagination: false,
    })
  ).docs[0]
  const wLayout = (wDoc?.layout ?? []) as { blockType: string; content?: unknown }[]
  const wLine = planWarrantyPage(
    wDoc ? (wLayout.find((b) => b.blockType === 'richText')?.content ?? {}) : null,
    before.layout[0].content,
    after.layout[0].content,
  )
  plan.push(wLine)
  if (wDoc && wLine.status === 'change')
    writes.push({
      what: '/warranty text',
      // Same as `seed:legal --write` for this one page: title, text, description (uk).
      run: () =>
        payload.update({
          collection: 'pages',
          id: wDoc.id,
          locale: 'uk',
          data: {
            title: after.title,
            layout: after.layout as never,
            seoDescription: after.seoDescription,
          },
        }),
    })

  // ---- vacancy «Автослюсар»
  const vDoc = (
    await payload.find({
      collection: 'vacancies',
      where: { slug: { equals: 'avtoslyusar' } },
      limit: 1,
      depth: 0,
      locale: 'uk',
      pagination: false,
    })
  ).docs[0]
  const vac = planVacancy((vDoc as VacancyDoc | undefined) ?? null)
  plan.push(...vac.lines)
  if (vDoc && vac.data) {
    const data = vac.data
    writes.push({
      what: 'vacancy avtoslyusar',
      run: () =>
        payload.update({ collection: 'vacancies', id: vDoc.id, locale: 'uk', data: data as never }),
    })
  }

  // ---- settings
  const settings = await payload.findGlobal({ slug: 'settings', depth: 0 })
  const set = planSettings(settings)
  plan.push(...set.lines)
  if (set.data) {
    const data = set.data
    writes.push({
      what: 'settings',
      run: () => payload.updateGlobal({ slug: 'settings', data: data as never }),
    })
  }

  // ---- reviews
  const reviews = (
    await payload.find({
      collection: 'reviews',
      depth: 0,
      limit: 0,
      pagination: false,
      overrideAccess: true,
    })
  ).docs as ReviewDoc[]
  const rev = planReviews(reviews, SEED_REVIEWS)
  plan.push(...rev.lines)
  for (const id of rev.unpublish)
    writes.push({
      what: `review #${id}`,
      run: () => payload.update({ collection: 'reviews', id, data: { published: false } }),
    })

  // ---- report
  for (const l of plan) log(`${MARK[l.status]} ${l.area}: ${l.text}`)
  const n = (s: PlanLine['status']) => plan.filter((l) => l.status === s).length
  log(`plan: ${n('change')} change(s), ${n('done')} already done, ${n('skipped')} skipped`)
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  for (const w of writes) {
    await w.run()
    log(`written: ${w.what}`)
  }
  log(`done: ${writes.length} write(s)`)
  await revalidateWebAfterScript('apply:client-1412')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
