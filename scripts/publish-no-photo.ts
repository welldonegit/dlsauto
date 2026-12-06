import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import config from '../src/payload.config'
import { hidesUntilReview } from '../src/lib/rules'

/**
 * Publish products that were hidden ONLY because they have no photo (client
 * 02.12). Such a part is now shown with the placeholder; it keeps `needsReview`
 * + the `no_photo` reason so the manager can still filter «нет фото» in the admin.
 * A product that also has another review reason stays hidden.
 *
 *   pnpm fix:no-photo           — dry run (report only)
 *   pnpm fix:no-photo --write   — publish them (status → in_stock)
 *
 * Idempotent: re-running changes nothing once published. No --reset.
 */

const WRITE = process.argv.includes('--write')

async function main() {
  const payload = await getPayload({ config })
  const hidden = await payload.find({
    collection: 'products',
    where: { and: [{ status: { equals: 'hidden' } }, { needsReview: { equals: true } }] },
    limit: 100000,
    depth: 0,
    pagination: false,
  })

  const toPublish = hidden.docs.filter((p) => {
    const reasons = (p.reviewReasons as string[] | null) ?? []
    return reasons.length > 0 && !hidesUntilReview(reasons)
  })

  console.log(
    `hidden+needsReview: ${hidden.docs.length}; publish (no_photo only): ${toPublish.length} ${WRITE ? '— writing' : '(dry)'}`,
  )
  if (WRITE) {
    for (const p of toPublish) {
      await payload.update({ collection: 'products', id: p.id, data: { status: 'in_stock' } })
    }
  }
  for (const p of toPublish.slice(0, 5))
    console.log(`  ${p.sku} — ${(p as { name?: string }).name ?? ''}`)
  if (WRITE && toPublish.length) await revalidateWebAfterScript('fix:no-photo')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
