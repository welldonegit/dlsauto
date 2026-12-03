import type { Payload } from 'payload'

import type { SiteProductRef } from '@/integrations/prom/export-match'

/** sku + promId of every site product (hidden and sold included). */
export async function loadSiteProductRefs(payload: Payload): Promise<SiteProductRef[]> {
  const res = await payload.find({
    collection: 'products',
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: { sku: true, promId: true },
  })
  return res.docs.map((p) => ({ sku: p.sku, promId: p.promId ?? null }))
}
