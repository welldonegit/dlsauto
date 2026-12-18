/**
 * `prom:sync` rules (STAGE_PROM_SYNC_1712): bring the site in line with a fresh
 * Prom export, by promId. Pure planning — the script reads the DB and the file,
 * these functions decide, the script writes.
 *
 * Existing product (step 2): price from Prom (not with PRICE_FROM_KEYCRM, Р92 —
 * then a difference is only shown); status and quantity by the import
 * rules (Р57, Р58). Nothing else is touched (name, description, model, type,
 * photos, article, review reasons). A hidden product stays hidden. Linked with
 * KeyCRM (`keycrmOfferId`, step 3) — KeyCRM owns quantity and status, only the
 * price changes. A part reserved by a site order (`inReserve > 0`) keeps its
 * quantity and status: Prom does not know the reserve, its count would put the
 * reserved piece back on sale.
 *
 * On the site but gone from the export (step 4) — «Продано» (status `sold`,
 * the page stays, Р39).
 *
 * In the export but not on the site (step 5) — created like `import:prom`
 * does; before that (step 6) matched by Prom picture ids with products that
 * have no promId (the admin import of 17.12: the client's photo files are named
 * by the Prom picture id). A unique match with an open product gets its promId;
 * a match with a draft, or an unclear one, is neither created nor changed.
 *
 * Guards (step 7): too many new / gone listings or price changes → `--write`
 * needs `--force`.
 */
import { normalizeOem } from '@/lib/rules'

import { resolveAvailability } from './availability'
import type { ExportRow } from './parse'

export type SiteStatus = 'in_stock' | 'sold' | 'hidden'

/** A site product that carries a promId (what sync compares). */
export type SiteProduct = {
  id: number
  sku: string
  promId: string
  status: SiteStatus
  quantity: number
  inReserve: number
  price: number
  keycrmOfferId: number | null
}

export type FieldChange<T> = { from: T; to: T }

export type ProductChange = {
  id: number
  sku: string
  promId: string
  price?: FieldChange<number>
  status?: FieldChange<SiteStatus>
  quantity?: FieldChange<number>
}

/** Why a field was left as is although Prom differs (shown in the plan). */
export type KeepNote =
  | 'keycrm' // linked with KeyCRM — quantity / status are KeyCRM's
  | 'reserve' // a site order holds the part
  | 'hidden' // hidden («на перевірці» or by hand) stays hidden
  | 'price_from' // Prom price «від» — not a real price
  | 'currency' // Prom price not in UAH
  | 'price_zero' // Prom price empty / 0
  | 'on_order' // Prom availability is a number (under order) — in stock, no reason added

export type ProductPlan = {
  change: ProductChange | null
  notes: KeepNote[]
  /** Prices from KeyCRM (Р92): Prom's price differs — shown, never taken. */
  priceDrift?: { prom: number; site: number }
}

/** The Prom price the site takes, or the reason it is not taken. */
export function promPrice(ex: Pick<ExportRow, 'price' | 'priceFrom' | 'currency'>): {
  price: number | null
  note?: KeepNote
} {
  if (ex.priceFrom) return { price: null, note: 'price_from' }
  if (ex.currency && ex.currency !== 'UAH') return { price: null, note: 'currency' }
  if (!(ex.price > 0)) return { price: null, note: 'price_zero' }
  return { price: ex.price }
}

function finish(change: ProductChange, notes: KeepNote[]): ProductPlan {
  const changed = change.price || change.status || change.quantity
  return { change: changed ? change : null, notes }
}

/**
 * Step 2–3: an existing product against its export row. `priceFromKeycrm`
 * (PRICE_FROM_KEYCRM, Р92): the price is KeyCRM's — Prom's is not taken, a
 * difference is only reported (`priceDrift`).
 */
export function planExisting(
  site: SiteProduct,
  ex: Pick<ExportRow, 'price' | 'priceFrom' | 'currency' | 'avail' | 'qty'>,
  opts: { priceFromKeycrm?: boolean } = {},
): ProductPlan {
  const change: ProductChange = { id: site.id, sku: site.sku, promId: site.promId }
  const notes: KeepNote[] = []
  let priceDrift: ProductPlan['priceDrift']

  const p = promPrice(ex)
  if (p.price != null) {
    if (p.price !== site.price) {
      if (opts.priceFromKeycrm) priceDrift = { prom: p.price, site: site.price }
      else change.price = { from: site.price, to: p.price }
    }
  } else if (p.note && ex.price !== site.price) notes.push(p.note)

  const avail = resolveAvailability(ex.avail, ex.qty)
  if (avail.reasons.includes('on_order')) notes.push('on_order')
  const promSold = avail.status === 'sold'

  // Status (Р58): «−» → sold, anything else → in stock; hidden stays hidden.
  // Quantity (Р57): as on Prom, blank / 0 → 1; a sold listing keeps the site's
  // number — the status already says «Продано».
  const status: FieldChange<SiteStatus> | undefined =
    site.status !== 'hidden' && (promSold ? 'sold' : 'in_stock') !== site.status
      ? { from: site.status, to: promSold ? 'sold' : 'in_stock' }
      : undefined
  const quantity: FieldChange<number> | undefined =
    !promSold && avail.quantity !== site.quantity
      ? { from: site.quantity, to: avail.quantity }
      : undefined
  if (site.status === 'hidden') notes.push('hidden')

  // KeyCRM owns quantity and status of a linked product (step 3); a site order's
  // reserve is unknown to Prom. Noted only when Prom would change something.
  const blocked: KeepNote | null =
    site.keycrmOfferId != null ? 'keycrm' : site.inReserve > 0 ? 'reserve' : null
  if (blocked) {
    if (status || quantity) notes.push(blocked)
    return { ...finish(change, notes), ...(priceDrift ? { priceDrift } : {}) }
  }
  if (status) change.status = status
  if (quantity) change.quantity = quantity
  return { ...finish(change, notes), ...(priceDrift ? { priceDrift } : {}) }
}

/** Step 4: a product whose listing is no longer in the export. */
export function planMissing(site: SiteProduct): ProductPlan {
  const change: ProductChange = { id: site.id, sku: site.sku, promId: site.promId }
  if (site.status === 'hidden') return { change: null, notes: ['hidden'] }
  if (site.status === 'sold') return { change: null, notes: [] }
  if (site.keycrmOfferId != null) return { change: null, notes: ['keycrm'] }
  if (site.inReserve > 0) return { change: null, notes: ['reserve'] }
  change.status = { from: site.status, to: 'sold' }
  return finish(change, [])
}

// ------------------------------------------------------- step 6: new listings

/**
 * Prom picture id from a Prom image URL (`…/7914667319_nasos-….jpg`) or from a
 * file name the client saved from Prom (`7914679544_w1280_h1280_photo_4….webp`,
 * possibly inside folders): the leading run of digits of the base name.
 */
export function promPictureId(urlOrName: string): string | null {
  const base = (urlOrName.split('?')[0] ?? '').split(/[\\/]/).pop() ?? ''
  const m = /^(\d{6,})(?:[_.-]|$)/.exec(base)
  return m ? m[1] : null
}

/** Codes compared between a listing and a product: normalized, leading zeros off. */
export function matchCode(raw: string): string | null {
  const n = normalizeOem(raw).replace(/^0+/, '')
  return n && n.length >= 4 ? n : null
}

export type Lifecycle = 'legacy' | 'draft' | 'awaiting_keycrm' | 'open'

/** A site product without promId that a new listing may already be. */
export type MatchCandidate = {
  id: number
  sku: string
  name: string
  lifecycle: Lifecycle
  pictureIds: string[]
  codes: string[]
}

export type NewListing = {
  promId: string
  name: string
  pictureIds: string[]
  codes: string[]
}

export type ListingMatch =
  /** No product found — create it. */
  | { kind: 'create' }
  /** One open product, by photos both ways (or by code, see below) — write the promId. */
  | { kind: 'link'; productId: number; sku: string; by: 'photo' | 'code'; shared: number }
  /** A draft is this listing — neither create nor change, show. */
  | { kind: 'draft'; products: { id: number; sku: string; by: 'photo' | 'code' }[] }
  /** Several / not open / only by code — neither create nor change, show. */
  | { kind: 'unclear'; products: { id: number; sku: string; by: 'photo' | 'code' }[] }

const overlap = (a: string[], b: Set<string>) => a.filter((x) => b.has(x)).length

/**
 * Step 6. A listing and a product match by Prom picture ids (photos); with no
 * photo in common, by code (the listing's Код_товару / OEM against the product's
 * OEM). A link needs: the product is the listing's single best photo match,
 * the listing is the product's single best, and the product is open; by code —
 * the only candidate, open, with no Prom photos, and no other new listing with
 * that code (owner 17.12). A draft among the matches, or anything else —
 * not created, not changed.
 */
export function matchNewListings(
  listings: NewListing[],
  candidates: MatchCandidate[],
): Map<string, ListingMatch> {
  const candPics = new Map(candidates.map((c) => [c.id, new Set(c.pictureIds)]))
  const candCodes = new Map(
    candidates.map((c) => [c.id, new Set(c.codes.map(matchCode).filter(Boolean) as string[])]),
  )
  // Photo scores both ways.
  const byListing = new Map<string, { c: MatchCandidate; n: number }[]>()
  const byProduct = new Map<number, { promId: string; n: number }[]>()
  for (const l of listings) {
    const hits: { c: MatchCandidate; n: number }[] = []
    for (const c of candidates) {
      const n = overlap([...new Set(l.pictureIds)], candPics.get(c.id)!)
      if (n > 0) {
        hits.push({ c, n })
        const list = byProduct.get(c.id) ?? []
        list.push({ promId: l.promId, n })
        byProduct.set(c.id, list)
      }
    }
    byListing.set(l.promId, hits)
  }
  const singleBest = <T extends { n: number }>(xs: T[]): T | null => {
    if (!xs.length) return null
    const max = Math.max(...xs.map((x) => x.n))
    const top = xs.filter((x) => x.n === max)
    return top.length === 1 ? top[0] : null
  }

  const listingCodes = (l: NewListing) =>
    new Set(l.codes.map(matchCode).filter(Boolean) as string[])

  const out = new Map<string, ListingMatch>()
  for (const l of listings) {
    const hits = byListing.get(l.promId) ?? []
    if (hits.length) {
      const best = singleBest(hits)
      const back = best ? singleBest(byProduct.get(best.c.id) ?? []) : null
      if (best && back?.promId === l.promId && best.c.lifecycle === 'open') {
        out.set(l.promId, {
          kind: 'link',
          productId: best.c.id,
          sku: best.c.sku,
          by: 'photo',
          shared: best.n,
        })
        continue
      }
      const products = hits.map((h) => ({ id: h.c.id, sku: h.c.sku, by: 'photo' as const }))
      const draft = hits.some((h) => h.c.lifecycle === 'draft')
      out.set(l.promId, draft ? { kind: 'draft', products } : { kind: 'unclear', products })
      continue
    }
    const byCode = candidates.filter((c) => overlap([...listingCodes(l)], candCodes.get(c.id)!) > 0)
    // By code alone (owner 17.12: an open product opened without photos): the
    // single candidate, open, with no Prom photos of its own, and no other new
    // listing carrying its code.
    if (byCode.length === 1) {
      const c = byCode[0]
      const others = listings.filter(
        (o) => o.promId !== l.promId && overlap([...listingCodes(o)], candCodes.get(c.id)!) > 0,
      )
      if (c.lifecycle === 'open' && c.pictureIds.length === 0 && others.length === 0) {
        out.set(l.promId, { kind: 'link', productId: c.id, sku: c.sku, by: 'code', shared: 0 })
        continue
      }
    }
    if (byCode.length) {
      const products = byCode.map((c) => ({ id: c.id, sku: c.sku, by: 'code' as const }))
      const draft = byCode.some((c) => c.lifecycle === 'draft')
      out.set(l.promId, draft ? { kind: 'draft', products } : { kind: 'unclear', products })
      continue
    }
    out.set(l.promId, { kind: 'create' })
  }
  return out
}

// ------------------------------------------------------------ step 7: guards

export const GUARD_MAX_NEW = 60
export const GUARD_MAX_GONE = 60

/**
 * Why `--write` must refuse without `--force`: more than 60 new listings, more
 * than 60 gone, or a price change on more than a third of the products compared.
 */
export function guardReasons(counts: {
  newListings: number
  gone: number
  priceChanges: number
  compared: number
}): string[] {
  const out: string[] = []
  if (counts.newListings > GUARD_MAX_NEW)
    out.push(`нових оголошень ${counts.newListings} > ${GUARD_MAX_NEW}`)
  if (counts.gone > GUARD_MAX_GONE) out.push(`зниклих ${counts.gone} > ${GUARD_MAX_GONE}`)
  if (counts.compared > 0 && counts.priceChanges * 3 > counts.compared)
    out.push(`ціна змінюється у ${counts.priceChanges} з ${counts.compared} (> третини)`)
  return out
}
