import type { Locale } from '@/i18n/config'
import { getPayloadClient } from '@/lib/payload'
import { siteMediaUrl } from '@/lib/media-url'
import { availability, isBulky, modelYears, VISIBLE_WHERE, type Availability } from '@/lib/rules'
import type { Media, Model, PartType, Product } from '@/payload-types'

/**
 * Server-authoritative cart lines (prompt §А). The cart lives in the browser,
 * so when the drawer or checkout opens we re-read the real products by SKU here:
 * current price, live availability (Р39) and available quantity. Sold/reserved
 * parts are returned with their state so the UI can mark them "щойно забрали"
 * and drop them from the order; the client snapshot is never trusted for the
 * order itself. Hidden products resolve to nothing (treated as gone).
 */

function imageUrl(m: number | Media | null | undefined): string | null {
  if (!m || typeof m !== 'object') return null
  if (m.mimeType?.startsWith('video/')) return null
  return siteMediaUrl(m, ['card'])
}

function donorLabel(model: Model | null): string {
  if (!model) return ''
  const years = modelYears(model)
  return years ? `${model.name} ${years}` : model.name
}

export type CartLine = {
  sku: string
  name: string
  donor: string
  oem: string | null
  price: number
  photo: string | null
  city: string
  availability: Availability
  /** Buyable quantity right now (0 when sold/reserved/hidden). */
  maxQty: number
  /** Bulky part → prepayment rule at checkout (DEV_CONTEXT §5). */
  bulky: boolean
}

export async function cartLines(skus: string[], locale: Locale = 'uk'): Promise<CartLine[]> {
  if (!skus.length) return []
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'products',
    locale,
    where: { and: [{ sku: { in: skus.slice(0, 200) } }, ...VISIBLE_WHERE] },
    limit: 200,
    depth: 2, // model (donor label), photos, pickup point
  })
  const bySku = new Map(res.docs.map((p) => [p.sku, p]))
  return skus
    .map((sku): CartLine | null => {
      const p = bySku.get(sku) as Product | undefined
      if (!p) return null
      const model = p.model && typeof p.model === 'object' ? p.model : null
      const partType =
        p.partType && typeof p.partType === 'object' ? (p.partType as PartType) : null
      const pickup = p.pickupPoint && typeof p.pickupPoint === 'object' ? p.pickupPoint : null
      const photos = (p.photos ?? []).map(imageUrl).filter((u): u is string => !!u)
      const avail = availability({
        status: p.status,
        quantity: p.quantity,
        inReserve: p.inReserve ?? 0,
        lifecycle: p.lifecycle,
      })
      return {
        sku: p.sku,
        name: p.name,
        donor: donorLabel(model),
        oem: p.oem?.[0]?.number ?? null,
        price: p.price,
        photo: photos[0] ?? null,
        city: pickup?.name ?? '',
        availability: avail,
        maxQty: avail === 'in_stock' ? Math.max(0, p.quantity ?? 0) : 0,
        bulky: isBulky(p.bulkyOverride, partType?.bulky),
      }
    })
    .filter((l): l is CartLine => l !== null)
}
