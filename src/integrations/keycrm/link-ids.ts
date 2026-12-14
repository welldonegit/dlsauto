/**
 * Plan for filling `keycrmOfferId` / `keycrmProductId` by sku after the catalog is
 * loaded into KeyCRM (stage 6 §6, KEYCRM_PLAN §3.5 В2). Pure: KeyCRM offers in,
 * site products in, a plan out — the script (`pnpm keycrm:link-ids`) prints it
 * and writes it only with `--write`. An offer carrying one of our previous skus
 * is linked and flagged (its sku in KeyCRM is stale).
 *
 * Re-link (owner 14.12: the sku is the key, the stored offer id only a hint): a
 * linked product whose exact sku has exactly one non-archived KeyCRM offer, not
 * linked to another product of ours, with another id → `relink` (the card was
 * deleted in KeyCRM and imported again). Two offers with the sku, an archived
 * one, a match by an old sku only or by case only → a conflict, never
 * overwritten.
 */
export type LinkOffer = {
  id: number
  product_id: number
  sku: string | null
  /** The offer or its KeyCRM product is archived. */
  archived?: boolean
}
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
  /** Linked to an offer KeyCRM no longer has under this sku → the one it has now. */
  relink: {
    productId: number
    sku: string
    fromOfferId: number
    offerId: number
    keycrmProductId: number
  }[]
  already: number
  conflicts: string[]
  /** KeyCRM offers with no site product. */
  orphanOffers: string[]
  /** Site products KeyCRM does not have. */
  missing: string[]
}

export function planLinks(offers: LinkOffer[], products: LinkProduct[]): LinkPlan {
  const plan: LinkPlan = {
    link: [],
    relink: [],
    already: 0,
    conflicts: [],
    orphanOffers: [],
    missing: [],
  }
  const exactCount = new Map<string, number>()
  for (const o of offers) {
    const s = (o.sku ?? '').trim()
    if (s) exactCount.set(s, (exactCount.get(s) ?? 0) + 1)
  }
  /** Offer id → the product of ours already linked to it. */
  const owner = new Map<number, LinkProduct>()
  for (const p of products) if (p.keycrmOfferId != null) owner.set(p.keycrmOfferId, p)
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
      const other = owner.get(o.id)
      const why = !direct
        ? 'by an old sku'
        : (exactCount.get(sku) ?? 0) > 1
          ? 'two KeyCRM offers'
          : o.archived
            ? 'archived in KeyCRM'
            : other && other.id !== p.id
              ? `offer linked to ${other.sku}`
              : null
      if (why) {
        plan.conflicts.push(
          `${p.sku}: linked to offer ${p.keycrmOfferId}, KeyCRM says ${o.id} (${why})`,
        )
      } else {
        plan.relink.push({
          productId: p.id,
          sku: p.sku,
          fromOfferId: p.keycrmOfferId,
          offerId: o.id,
          keycrmProductId: o.product_id,
        })
      }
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
  for (const p of products) {
    if (linked.has(p.id)) continue
    if (p.keycrmOfferId == null) {
      plan.missing.push(p.sku)
      continue
    }
    // Linked, no exact sku in KeyCRM: one differing only by case is a conflict.
    const lower = p.sku.toLocaleLowerCase('uk')
    const loose = offers.filter((o) => (o.sku ?? '').trim().toLocaleLowerCase('uk') === lower)
    if (loose.length)
      plan.conflicts.push(
        `${p.sku}: linked to offer ${p.keycrmOfferId}, KeyCRM has the sku only in another case (${loose.map((o) => o.id).join(', ')})`,
      )
  }
  return plan
}
