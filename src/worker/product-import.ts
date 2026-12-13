import { log } from '@/integrations/http'
import { checkNextUpload, cleanUpImports } from '@/lib/product-import/check'
import { getPayloadClient } from '@/lib/payload'

/**
 * «Імпорт товарів» in the worker (batch 26). Session 26.1: check fully received
 * files (table rows, archive catalog — ARCH §5, §8, §9) and clean up. Up to
 * `max` files per tick; the state is in the DB, so a restart resumes.
 */
export async function runProductImportTick(max = 5): Promise<number> {
  const payload = await getPayloadClient()
  let done = 0
  while (done < max && (await checkNextUpload(payload, (l, m) => log('import', l, m)))) done++
  return done
}

export async function runProductImportCleanup(): Promise<void> {
  const payload = await getPayloadClient()
  const n = await cleanUpImports(payload)
  if (n) log('import', 'info', `removed ${n} abandoned upload(s)`)
}
