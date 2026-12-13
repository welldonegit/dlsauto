import { log } from '@/integrations/http'
import { analyzeActiveBatch } from '@/lib/product-import/analyze'
import { checkNextUpload, cleanUpImports } from '@/lib/product-import/check'
import { processCreatingBatch } from '@/lib/product-import/create'
import {
  cleanArchives,
  processPhotoQueue,
  requeueInterruptedPhotos,
} from '@/lib/product-import/photos'
import { getPayloadClient } from '@/lib/payload'

/**
 * «Імпорт товарів» in the worker (batch 26). Check fully received files (table
 * rows, archive catalog — ARCH §5, §8, §9, session 26.1), then — once no file
 * is waiting for its check — the batch analysis (rows parsed, validated, matched
 * to photo folders, «поточне → нове», similar rows — 26.2a), and the confirmed
 * batch: drafts created, updates applied (26.2b). Up to `max` files per tick;
 * the state is in the DB, so a restart resumes.
 */
const say = (l: 'info' | 'warn' | 'error', m: string) => log('import', l, m)

export async function runProductImportTick(max = 5): Promise<number> {
  const payload = await getPayloadClient()
  let done = 0
  while (done < max && (await checkNextUpload(payload, say))) done++
  if (done < max && (await analyzeActiveBatch(payload, say))) done++
  if (await processCreatingBatch(payload, say)) done++
  await cleanArchives(payload)
  return done
}

/**
 * Photo queue (26.2b): its own job, so a long batch of photos never holds up the
 * checks and the creation. The first run puts photos cut by a restart back.
 */
let photosStarted = false
export async function runProductImportPhotos(): Promise<number> {
  const payload = await getPayloadClient()
  if (!photosStarted) {
    photosStarted = true
    const n = await requeueInterruptedPhotos(payload)
    if (n) say('info', `${n} photo(s) interrupted by a restart — queued again`)
  }
  return processPhotoQueue(payload, say)
}

export async function runProductImportCleanup(): Promise<void> {
  const payload = await getPayloadClient()
  const n = await cleanUpImports(payload)
  if (n) log('import', 'info', `removed ${n} abandoned upload(s)`)
}
