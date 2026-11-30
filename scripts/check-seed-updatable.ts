import './load-env'

import { getPayload } from 'payload'

import config from '../src/payload.config'

/**
 * P4 probe: does every seeded product survive a form-equivalent update?
 * Re-saves each product with validation ON (as the admin form / REST PATCH do),
 * touching only `price`. Logs the first validation error per product.
 */
async function main() {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({ collection: 'products', limit: 1000, depth: 0 })
  let ok = 0
  const failures: string[] = []
  for (const p of docs) {
    try {
      await payload.update({
        collection: 'products',
        id: p.id,
        data: { price: p.price },
        overrideAccess: true,
      })
      ok++
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const data = (err as { data?: { errors?: { path: string; message: string }[] } })?.data
      const detail = data?.errors?.map((e) => `${e.path}: ${e.message}`).join('; ') ?? ''
      failures.push(`${p.sku}: ${msg}${detail ? ` — ${detail}` : ''}`)
    }
  }
  console.log(`updatable: ${ok}/${docs.length}`)
  if (failures.length) {
    console.log('FAILURES:')
    for (const f of failures) console.log('  ' + f)
    process.exitCode = 1
  }
  process.exit(process.exitCode ?? 0)
}

void main()
