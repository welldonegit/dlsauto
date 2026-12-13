import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import config from '../src/payload.config'
import { seedPartAliases } from './seed/part-aliases'

/**
 * `pnpm seed:part-aliases [--write]` — the starting synonyms of part types
 * (`partTypes.aliases`) from scripts/seed/part-aliases.ts: the import reads the
 * type of a product from its name with them (batch 26, Р54). Default is a dry
 * run: prints which types it would fill. `--write` fills only the types whose
 * synonyms are empty; types with synonyms (edited in the admin) are not
 * touched, a repeated run changes nothing. Nothing else is written. Drops the web
 * cache at the end. `db:seed` calls the same on a clean base. Run it in the
 * worker container (scripts/ ship in its image).
 */
async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[seed:part-aliases] ${m}`)
  const n = await seedPartAliases(payload, write, log)
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  log(`done: ${n} type(s) filled`)
  await revalidateWebAfterScript('seed:part-aliases')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
