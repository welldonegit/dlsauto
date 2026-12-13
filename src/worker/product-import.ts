import { log } from '@/integrations/http'
import { analyzeActiveBatch } from '@/lib/product-import/analyze'
import { checkNextUpload, cleanUpImports } from '@/lib/product-import/check'
import { getPayloadClient } from '@/lib/payload'

/**
 * «Імпорт товарів» in the worker (batch 26). Check fully received files (table
 * rows, archive catalog — ARCH §5, §8, §9, session 26.1), then — once no file
 * is waiting for its check — the batch analysis (rows parsed, validated, matched
 * to photo folders, «поточне → нове», similar rows — 26.2a), and clean up. Up
 * to `max` files per tick; the state is in the DB, so a restart resumes.
 */
export async function runProductImportTick(max = 5): Promise<number> {
  const payload = await getPayloadClient()
  const say = (l: 'info' | 'warn' | 'error', m: string) => log('import', l, m)
  let done = 0
  while (done < max && (await checkNextUpload(payload, say))) done++
  if (done < max && (await analyzeActiveBatch(payload, say))) done++
  return done
}

export async function runProductImportCleanup(): Promise<void> {
  const payload = await getPayloadClient()
  const n = await cleanUpImports(payload)
  if (n) log('import', 'info', `removed ${n} abandoned upload(s)`)
}
