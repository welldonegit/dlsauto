import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import config from '../src/payload.config'

import { seedVacanciesIfEmpty } from './seed/vacancies'

/**
 * `pnpm seed:vacancies` — the vacancies part of `db:seed` for a server whose base
 * is already filled (stage/prod: a full `db:seed` would overwrite admin edits on
 * every seeded page). Fills only what is empty: the three draft vacancies if the
 * collection has no record, the «Сторінка «Вакансії»» global if no field of it is
 * filled. Photos come from the media library by filename (no upload, no
 * docs/design-export needed); not found → the field stays empty. Data — one
 * source with db:seed (scripts/seed/vacancies.ts). Run it in the worker
 * container (DEPLOY §9.2) so the web cache is dropped at the end.
 */
async function run(): Promise<void> {
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[seed:vacancies] ${m}`)

  const res = await seedVacanciesIfEmpty({
    countVacancies: async () => (await payload.count({ collection: 'vacancies' })).totalDocs,
    createVacancy: (data) => payload.create({ collection: 'vacancies', data, locale: 'uk' }),
    readPage: async () =>
      // locale 'all' → localized fields come as { uk, ru }, not the generated type.
      (await payload.findGlobal({
        slug: 'vacanciesPage',
        locale: 'all',
        depth: 0,
      })) as unknown as Record<string, unknown>,
    writePage: (data) =>
      payload.updateGlobal({ slug: 'vacanciesPage', data: data as never, locale: 'uk' }),
    findMedia: async (filename) => {
      const r = await payload.find({
        collection: 'media',
        where: { filename: { equals: filename } },
        limit: 1,
        depth: 0,
        pagination: false,
      })
      return (r.docs[0]?.id as number | undefined) ?? null
    },
    log,
  })

  log('done')
  if (res.vacancies === 'created' || res.page === 'filled') {
    await revalidateWebAfterScript('seed:vacancies')
  }
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
