/**
 * Plan for filling `keycrmOfferId` / `keycrmProductId` by sku after the catalog is
 * loaded into KeyCRM (stage 6 §6, KEYCRM_PLAN §3.5 В2). Pure: KeyCRM offers in,
 * site products in, a plan out — the script (`pnpm keycrm:link-ids`) prints it
 * and writes it only with `--write`. Never overwrites an existing different id
 * (reported as a conflict); an offer carrying one of our previous skus is linked
 * and flagged (its sku in KeyCRM is stale).
 */
export type LinkOffer = { id: number; product_id: number; sku: string | null }
export type LinkProduct = {
  id: number
  sku: string
  previousSkus?: string[] | null
  keycrmOfferId?: number | null
}

export type LinkPlan = {
  link: {
    productId: number
    sku: string
    offerId: number
    keycrmProductId: number
    viaOldSku?: string
  }[]
  already: number
  conflicts: string[]
  /** KeyCRM offers with no site product. */
  orphanOffers: string[]
  /** Site products KeyCRM does not have. */
  missing: string[]
}

export function planLinks(offers: LinkOffer[], products: LinkProduct[]): LinkPlan {
  const plan: LinkPlan = { link: [], already: 0, conflicts: [], orphanOffers: [], missing: [] }
  const bySku = new Map<string, LinkProduct>()
  const byOld = new Map<string, LinkProduct>()
  for (const p of products) {
    bySku.set(p.sku, p)
    for (const s of p.previousSkus ?? []) if (!bySku.has(s)) byOld.set(s, p)
  }
  const seenSku = new Map<string, number>()
  const linked = new Set<number>()

  for (const o of offers) {
    const sku = (o.sku ?? '').trim()
    if (!sku) {
      plan.orphanOffers.push(`offer:${o.id} (no sku)`)
      continue
    }
    if (seenSku.has(sku)) {
      plan.conflicts.push(`${sku}: two KeyCRM offers (${seenSku.get(sku)}, ${o.id})`)
      continue
    }
    seenSku.set(sku, o.id)
    const direct = bySku.get(sku)
    const p = direct ?? byOld.get(sku)
    if (!p) {
      plan.orphanOffers.push(sku)
      continue
    }
    if (linked.has(p.id)) {
      plan.conflicts.push(`${p.sku}: matched by more than one KeyCRM offer`)
      continue
    }
    linked.add(p.id)
    if (p.keycrmOfferId === o.id) {
      plan.already += 1
      continue
    }
    if (p.keycrmOfferId != null) {
      plan.conflicts.push(`${p.sku}: linked to offer ${p.keycrmOfferId}, KeyCRM says ${o.id}`)
      continue
    }
    plan.link.push({
      productId: p.id,
      sku: p.sku,
      offerId: o.id,
      keycrmProductId: o.product_id,
      ...(direct ? {} : { viaOldSku: sku }),
    })
  }
  for (const p of products)
    if (!linked.has(p.id) && p.keycrmOfferId == null) plan.missing.push(p.sku)
  return plan
}
