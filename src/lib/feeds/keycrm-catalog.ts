import type { Payload, Where } from 'payload'

import { productAutoDescription } from '@/lib/auto-description'
import { getSiteUrl } from '@/lib/env'
import { availability } from '@/lib/rules/availability'
import { buildXlsx } from '@/lib/xlsx/write'
import { keycrmCatalogRows, type KeycrmCatalogItem } from '@/integrations/keycrm/catalog'
import type { Media, Product } from '@/payload-types'

import { absoluteUrl } from './site'

const PAGE = 100

/** Photo URLs of a product: images only (a video goes last in `photos[]`), absolute. */
export function productPhotoUrls(product: Product, siteUrl: string): string[] {
  return (product.photos ?? [])
    .filter((m): m is Media => typeof m === 'object' && m !== null)
    .filter((m) => (m.mimeType ?? '').startsWith('image/') && Boolean(m.url))
    .map((m) => absoluteUrl(siteUrl, m.url as string))
}

/**
 * Every product (hidden and sold included — owner 03.12: KeyCRM must be able to
 * link the Prom listings of all of them; stock comes from the stock file), in
 * sku order, as catalog items. `first` limits to the first N (trial import).
 */
export async function loadKeycrmCatalogItems(
  payload: Payload,
  opts: { first?: number; where?: Where } = {},
): Promise<KeycrmCatalogItem[]> {
  const siteUrl = getSiteUrl()
  const [seo, settings, pickups] = await Promise.all([
    payload.findGlobal({ slug: 'seo', locale: 'uk', depth: 0 }),
    payload.findGlobal({ slug: 'settings', locale: 'uk', depth: 0 }),
    payload.find({ collection: 'pickup-points', locale: 'uk', depth: 0, limit: 50 }),
  ])
  const defaultCity = (pickups.docs.find((p) => p.isDefault) ?? pickups.docs[0])?.name ?? null
  const items: KeycrmCatalogItem[] = []
  const want = opts.first && opts.first > 0 ? opts.first : Infinity
  for (let page = 1; items.length < want; page++) {
    const res = await payload.find({
      collection: 'products',
      locale: 'uk',
      depth: 2,
      sort: 'sku',
      ...(opts.where ? { where: opts.where } : {}),
      limit: Math.min(PAGE, want),
      page,
      overrideAccess: true,
    })
    for (const product of res.docs) {
      if (items.length >= want) break
      const sold =
        availability({
          status: product.status,
          quantity: product.quantity,
          inReserve: product.inReserve ?? 0,
        }) === 'sold'
      const category = typeof product.category === 'object' ? product.category?.name : ''
      const partType = typeof product.partType === 'object' ? product.partType?.name : ''
      items.push({
        sku: product.sku,
        name: product.name,
        description: productAutoDescription(seo, product, {
          sold,
          locale: 'uk', // the KeyCRM catalog is uk only
          cutoffHour: settings.dispatchCutoffHour ?? null,
          defaultCity,
        }),
        category: category ?? '',
        partType: partType ?? '',
        photoUrls: productPhotoUrls(product, siteUrl),
        price: product.price,
      })
    }
    if (!res.hasNextPage) break
  }
  return items
}

/**
 * The existing modes of the catalog file («Усі», «Перші N») never carry a new
 * product without a KeyCRM link (batch 26.4): drafts and products awaiting
 * KeyCRM go only through the file «Не пов'язані з KeyCRM» (fresh reconcile).
 * Old products (`legacy`) — exactly as before.
 */
export const EXISTING_MODES_WHERE: Where = {
  or: [{ lifecycle: { equals: 'legacy' } }, { keycrmOfferId: { exists: true } }],
}

/** The catalog .xlsx for KeyCRM. */
export async function buildKeycrmCatalog(
  payload: Payload,
  opts: { first?: number } = {},
): Promise<{ file: Buffer; count: number }> {
  const items = await loadKeycrmCatalogItems(payload, { ...opts, where: EXISTING_MODES_WHERE })
  return { file: buildXlsx('Товари', keycrmCatalogRows(items)), count: items.length }
}
