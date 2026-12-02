import './load-env'

import { getPayload } from 'payload'

import config from '../src/payload.config'
import { productSlug } from '../src/integrations/prom/slug'

/**
 * One-off: rebuild every product slug from the NAME alone, dropping the old Prom
 * code that used to be appended as the temp sku (owner 02.12). Mirrors the import
 * rule (`productSlug`), so a re-run after the import is a no-op.
 *
 *   pnpm resync:slug            — dry run: report how many would change, no writes
 *   pnpm resync:slug --write    — update the products whose slug differs
 *
 * Safe: the URL resolves by the sku in its tail, so changing a slug only makes the
 * former /product/<old-slug>-<sku> 301 to the new one (handled by the product
 * route). Idempotent — slugify is stable, so a second run changes nothing.
 */

const WRITE = process.argv.includes('--write')

async function main() {
  const payload = await getPayload({ config })
  const prods = await payload.find({
    collection: 'products',
    limit: 100000,
    depth: 0,
    pagination: false,
    locale: 'uk',
  })

  let changed = 0
  const samples: string[] = []
  for (const p of prods.docs) {
    const want = productSlug((p.name as string) ?? '')
    if (!want || want === p.slug) continue
    changed++
    if (samples.length < 10) samples.push(`${p.slug as string}  →  ${want}`)
    if (WRITE) await payload.update({ collection: 'products', id: p.id, data: { slug: want } })
  }

  console.log(
    `\nproducts: ${prods.docs.length} total, ${changed} ${WRITE ? 'updated' : 'to update'}`,
  )
  if (samples.length) console.log('examples:\n  ' + samples.join('\n  '))
  if (!WRITE) console.log('\n(dry run — pass --write to apply)')
  if (WRITE)
    console.log(
      '\n⚠ Slugs written directly to the DB — clear the site cache (restart web / clear .next).',
    )
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
