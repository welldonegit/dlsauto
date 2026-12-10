import { log } from '@/integrations/http'
import { type LeadPhotoRow, isOrphanExpired, orphanCutoff } from '@/lib/leads/photos'
import { getPayloadClient } from '@/lib/payload'

/**
 * Lead photo clean-up (STAGE_FORMS_24B, owner 10.12). A photo uploaded from
 * «Запитати про деталь» but never attached to a lead (the buyer changed their
 * mind, or the lead was a repeat) can no longer be attached after an hour, so
 * it is deleted — the record and its file. The worker runs this hourly, so an
 * orphan is gone within two hours (the owner's ceiling: a day).
 */
export async function runLeadPhotoCleanup(now = Date.now()): Promise<number> {
  const payload = await getPayloadClient()
  const r = await payload.find({
    collection: 'lead-photos',
    where: {
      and: [
        { lead: { exists: false } },
        { createdAt: { less_than: orphanCutoff(now).toISOString() } },
      ],
    },
    limit: 500,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: { formToken: true, lead: true, createdAt: true },
  })
  const ids = (r.docs as LeadPhotoRow[]).filter((p) => isOrphanExpired(p, now)).map((p) => p.id)
  if (!ids.length) return 0
  // Payload deletes the files with the records.
  await payload.delete({
    collection: 'lead-photos',
    where: { id: { in: ids } },
    overrideAccess: true,
  })
  log('leads', 'info', `lead photo clean-up: ${ids.length} unattached photo(s) deleted`)
  return ids.length
}
