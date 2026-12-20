import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import { loadLegalPages, seedLegalPages } from '../src/lib/legal/pages'
import config from '../src/payload.config'

/**
 * `pnpm seed:legal [--write]` — the four text pages (Оферта, Політика, Доставка
 * та оплата, Гарантія та повернення; STAGE_LEGAL_TEXTS) from scripts/seed/legal.
 * Same source and parser as `db:seed`. Default is a dry run: prints which pages
 * it would create and which it would overwrite. `--write` creates the missing
 * ones and overwrites title, text and meta description (uk) of the existing
 * ones, keeping the row id of the text block so its ru (`apply:ru-content`,
 * STAGE_RU_2) stays; ru itself is not written here. Other pages and settings are not
 * touched. Drops the web cache at the end. Run it in the worker container
 * (DEPLOY §9.2b); the texts ship in the image with scripts/.
 */
async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  // Parse first: a broken file stops before anything touches the base.
  const pages = loadLegalPages()
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[seed:legal] ${m}`)

  const plan = await seedLegalPages(
    pages,
    {
      findBySlug: async (slug) => {
        const r = await payload.find({
          collection: 'pages',
          where: { slug: { equals: slug } },
          limit: 1,
          depth: 0,
          pagination: false,
        })
        const doc = r.docs[0]
        if (!doc) return null
        // The richText block keeps its row id — a new row would drop its ru text.
        const block = (doc.layout ?? []).find((b) => b.blockType === 'richText')
        return { id: doc.id, blockId: block?.id ?? null }
      },
      create: (data) => payload.create({ collection: 'pages', data: data as never, locale: 'uk' }),
      update: (id, data) =>
        payload.update({ collection: 'pages', id, data: data as never, locale: 'uk' }),
    },
    { write },
  )

  for (const p of plan) {
    const verb = p.action === 'create' ? 'create' : 'overwrite'
    log(`${write ? '' : '[dry run] '}${verb} /${p.slug} — «${p.title}»`)
  }
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  log('done')
  await revalidateWebAfterScript('seed:legal')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
