/**
 * `price:align` (Р92, STAGE_PRICE_SYNC_1 step 6): the one-off write of the
 * site's prices into the KeyCRM cards before prices start coming FROM KeyCRM
 * (the site is aligned with Prom by `prom:sync` first). Pure planning: linked
 * products (`keycrmOfferId`) against the KeyCRM offers by id.
 */
import { keycrmPrice } from './prices'

export type AlignProduct = { id: number; sku: string; price: number; offerId: number }
export type AlignOffer = { id: number; sku: string | null; price: unknown; archived: boolean }

export type AlignDiff = { sku: string; offerId: number; keycrm: unknown; site: number }

export type AlignPlan = {
  same: number
  diffs: AlignDiff[]
  /** Linked to an offer KeyCRM does not list. */
  missing: { sku: string; offerId: number }[]
  /** Linked to an archived card — not written. */
  archived: { sku: string; offerId: number }[]
  /** The site's price is not a whole number > 0 — not written. */
  badSite: { sku: string; price: number }[]
}

export function planPriceAlign(products: AlignProduct[], offers: AlignOffer[]): AlignPlan {
  const byId = new Map(offers.map((o) => [o.id, o]))
  const plan: AlignPlan = { same: 0, diffs: [], missing: [], archived: [], badSite: [] }
  for (const p of [...products].sort((a, b) => a.sku.localeCompare(b.sku))) {
    const o = byId.get(p.offerId)
    if (!o) {
      plan.missing.push({ sku: p.sku, offerId: p.offerId })
      continue
    }
    if (o.archived) {
      plan.archived.push({ sku: p.sku, offerId: p.offerId })
      continue
    }
    if (!keycrmPrice(p.price).ok) {
      plan.badSite.push({ sku: p.sku, price: p.price })
      continue
    }
    const k = keycrmPrice(o.price)
    if (k.ok && k.price === p.price) plan.same += 1
    else plan.diffs.push({ sku: p.sku, offerId: p.offerId, keycrm: o.price, site: p.price })
  }
  return plan
}

/** `--sku=A,B` narrows the write to those articles (exact match). */
export function pickDiffs(diffs: AlignDiff[], skus: string[] | null): AlignDiff[] {
  if (!skus) return diffs
  const want = new Set(skus)
  return diffs.filter((d) => want.has(d.sku))
}
