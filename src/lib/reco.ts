import type { Position, RecoProduct, RelatedType, SideCond } from '@/lib/rules'
import type { PartType, Product } from '@/payload-types'

/**
 * Map a Payload Product to the matching engine's RecoProduct (DEV_CONTEXT §5).
 * The product must be fetched at depth ≥1 so partType (for `broad`), model,
 * category, donor and alsoFits are populated; OEM comes from the normalized
 * array. Wheels (Р49) get a size key from their diameter/PCD spec values.
 */

const idOf = (v: number | { id: number } | null | undefined): number | null =>
  v == null ? null : typeof v === 'object' ? v.id : v

/**
 * The Р49 size key (DEV_CONTEXT §5): a tire by its size ("tire:245/75 R16"), a
 * disk by diameter + PCD ("R16|6x139.7"). A disk without PCD has no key — the
 * same diameter with another bolt pattern does not fit, so no automatic
 * alternatives until PCD is filled. null — not a wheel or not filled.
 */
export function wheelKey(p: Pick<Product, 'specValues'>): string | null {
  const specs = p.specValues ?? []
  const val = (key: string) => specs.find((s) => s.key === key)?.value?.trim() || null
  const tire = val('tireSize')
  if (tire) return `tire:${tire}`
  const diameter = val('diameter')
  const pcd = val('pcd')
  return diameter && pcd ? `${diameter}|${pcd}` : null
}

export function toReco(p: Product): RecoProduct {
  const pt = typeof p.partType === 'object' ? (p.partType as PartType) : null
  return {
    id: p.id,
    partTypeId: idOf(p.partType) ?? -1,
    broad: !!pt?.broad,
    position: (p.position ?? null) as Position | null,
    modelId: idOf(p.model),
    alsoFitsIds: (p.alsoFits ?? []).map((m) => idOf(m)).filter((x): x is number => x != null),
    donorId: idOf(p.donor),
    categoryId: idOf(p.category),
    oem: p.oemNormalized ?? [],
    cross: p.crossNormalized ?? [],
    conditionLabel: p.conditionLabel,
    price: p.price,
    wheelKey: wheelKey(p),
  }
}

/** The related types (with side condition) of a product's part type — for «З цим купують». */
export function relatedTypesOf(p: Product): RelatedType[] {
  const pt = typeof p.partType === 'object' ? (p.partType as PartType) : null
  return (pt?.relatedTypes ?? [])
    .map((r) => ({ typeId: idOf(r.type), side: r.side as SideCond }))
    .filter((r): r is RelatedType => r.typeId != null)
}
