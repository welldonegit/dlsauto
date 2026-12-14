/**
 * New products of the site in KeyCRM (batch 26, ARCH §11.3, §13). Pure pieces
 * of the Р84 pass and the reconcile buttons (26.4):
 *  - {@link readOffersBySku}: a COMPLETE read of KeyCRM offers by our skus.
 *    «Not in KeyCRM» counts only when every page answered 2xx with the expected
 *    shape and the pages add up to `total`; anything else — «не перевірено»
 *    for that group of skus (neither linked nor created, retried next pass);
 *  - {@link classifyOffers}: per sku — link (exactly one offer, exact sku,
 *    not archived, not linked to another product of ours), mismatch (two
 *    offers, archived, linked elsewhere, differs only by case) or missing.
 */
import type { KeycrmClient } from './client'
import { getOffers, type Offer, type Paginated } from './api'

export type OfferWithFlags = Offer & {
  is_archived?: boolean
  product?: Offer['product'] & { is_archived?: boolean }
}

/** Skus per filtered request (KeyCRM page size). */
export const SKUS_PER_READ = 50
/** Pages per group before giving up as «не перевірено». */
const MAX_PAGES = 20

export type OfferRead = {
  offers: OfferWithFlags[]
  /** Skus whose group could not be read completely — «не перевірено». */
  unverified: string[]
}

function isPage(v: unknown): v is Paginated<OfferWithFlags> {
  if (!v || typeof v !== 'object') return false
  const p = v as Partial<Paginated<unknown>>
  return Array.isArray(p.data) && typeof p.total === 'number' && Number.isFinite(p.total)
}

/**
 * Read every KeyCRM offer carrying one of `skus` (groups of 50, all pages).
 * Never throws: a failed group lands in `unverified`.
 */
export async function readOffersBySku(
  client: KeycrmClient,
  skus: string[],
  get: typeof getOffers = getOffers,
): Promise<OfferRead> {
  const out: OfferRead = { offers: [], unverified: [] }
  const unique = [...new Set(skus.filter(Boolean))]
  for (let i = 0; i < unique.length; i += SKUS_PER_READ) {
    const group = unique.slice(i, i + SKUS_PER_READ)
    const got: OfferWithFlags[] = []
    let complete = false
    try {
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const res: unknown = await get(client, { skus: group, page })
        if (!isPage(res)) break
        if (res.current_page != null && Number(res.current_page) !== page) break
        got.push(...res.data)
        if (got.length === res.total) {
          complete = true
          break
        }
        if (got.length > res.total || res.data.length === 0) break
      }
    } catch {
      complete = false
    }
    if (complete) out.offers.push(...got)
    else out.unverified.push(...group)
  }
  return out
}

export type OfferVerdict =
  | { sku: string; kind: 'link'; offerId: number; productId: number }
  | { sku: string; kind: 'mismatch'; text: string }
  | { sku: string; kind: 'missing' }

const norm = (s: string | null | undefined) => (s ?? '').trim()

/**
 * What to do with each of our skus, given the complete KeyCRM read.
 * `linkedElsewhere`: offer id → sku of the site product already linked to it.
 */
export function classifyOffers(
  skus: string[],
  offers: OfferWithFlags[],
  linkedElsewhere: Map<number, string>,
): OfferVerdict[] {
  return skus.map((sku): OfferVerdict => {
    const exact = offers.filter((o) => norm(o.sku) === sku)
    if (exact.length > 1)
      return {
        sku,
        kind: 'mismatch',
        text: `У KeyCRM ${exact.length} картки з цим артикулом (${exact.map((o) => o.id).join(', ')}).`,
      }
    if (exact.length === 1) {
      const o = exact[0]
      if (o.is_archived || o.product?.is_archived)
        return { sku, kind: 'mismatch', text: `Картка KeyCRM ${o.id} в архіві.` }
      const other = linkedElsewhere.get(o.id)
      if (other != null && other !== sku)
        return {
          sku,
          kind: 'mismatch',
          text: `Картка KeyCRM ${o.id} уже пов'язана з товаром ${other}.`,
        }
      return { sku, kind: 'link', offerId: o.id, productId: o.product_id }
    }
    const lower = sku.toLocaleLowerCase('uk')
    const loose = offers.filter((o) => norm(o.sku).toLocaleLowerCase('uk') === lower)
    if (loose.length)
      return {
        sku,
        kind: 'mismatch',
        text: `Артикул у KeyCRM відрізняється регістром: ${loose.map((o) => norm(o.sku)).join(', ')}.`,
      }
    return { sku, kind: 'missing' }
  })
}
