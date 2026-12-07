/**
 * «Запчастини на пікапи / позашляховики» tabs (DEV_CONTEXT §5, owner 07.12).
 *
 * A tab is a published model of the block's body type with in-stock parts. Its
 * cards: the block's manually pinned parts of that model first, in the order of
 * the block's `pinned` field, then the automatic fill, without repeats, up to
 * the block's `limit`. The data layer (`getVehicleCards`) hands in only what
 * passes `IN_STOCK_WHERE`: a pinned part that is sold / reserved / hidden is
 * simply absent from `pinned` (it stays in the field), and a pinned part of a
 * model outside the block's models (other body type, unpublished) matches no tab.
 */

export type VehicleTabItem = { id: number }

export type VehicleTabModel<P extends VehicleTabItem> = {
  id: number
  /** The model's parts that pass IN_STOCK_WHERE (all of them, not just the shown ones). */
  inStock: number
  /** Automatic fill candidates, in fill order. */
  auto: readonly P[]
}

export type VehicleTabPinned<P extends VehicleTabItem> = { item: P; modelId: number | null }

export type VehicleTabResult<P extends VehicleTabItem> = {
  modelId: number
  inStock: number
  items: P[]
}

export function vehicleTabItems<P extends VehicleTabItem>(opts: {
  /** Block models in tab order (body type + published). */
  models: readonly VehicleTabModel<P>[]
  /** The block's `pinned` field, in its order. */
  pinnedIds: readonly number[]
  /** Pinned parts that pass IN_STOCK_WHERE, with their own model (`product.model`). */
  pinned: readonly VehicleTabPinned<P>[]
  limit: number
}): VehicleTabResult<P>[] {
  const limit = Math.max(0, Math.floor(opts.limit))
  const pinnedById = new Map(opts.pinned.map((p) => [p.item.id, p]))
  const out: VehicleTabResult<P>[] = []
  for (const model of opts.models) {
    if (model.inStock <= 0) continue
    const items: P[] = []
    const seen = new Set<number>()
    const push = (item: P) => {
      if (items.length >= limit || seen.has(item.id)) return
      seen.add(item.id)
      items.push(item)
    }
    for (const id of opts.pinnedIds) {
      const p = pinnedById.get(id)
      if (p && p.modelId === model.id) push(p.item)
    }
    for (const item of model.auto) push(item)
    out.push({ modelId: model.id, inStock: model.inStock, items })
  }
  return out
}

/**
 * The automatic fill order (owner 07.12): parts with photos first, then parts
 * without, each newest first (`-createdAt`). Pins are not reordered by this.
 * Stable: equal keys keep their input order.
 */
export function autoFillOrder<P>(
  items: readonly P[],
  hasPhoto: (p: P) => boolean,
  createdAt: (p: P) => string,
): P[] {
  return items
    .map((p, i) => ({ p, i, photo: hasPhoto(p), at: createdAt(p) }))
    .sort((a, b) => {
      if (a.photo !== b.photo) return a.photo ? -1 : 1
      if (a.at !== b.at) return a.at < b.at ? 1 : -1
      return a.i - b.i
    })
    .map((x) => x.p)
}
