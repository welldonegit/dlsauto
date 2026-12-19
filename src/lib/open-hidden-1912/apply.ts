/**
 * `pnpm apply:open-hidden --file=<json>` — opens hidden «на перевірці» cards
 * the owner checked by name (STAGE_OPEN_HIDDEN_1912_PROMPT.md, owner 19.12).
 * Pure planning, as `client-table-1612/apply.ts`: `planItem` takes the card as
 * it is in the base and the file's item, and returns plan lines and, when the
 * card opens, the patch. The script reads, prints, and with `--write` writes.
 *
 * A card opens only when all hold: found by its exact sku; `status = hidden`,
 * `lifecycle = legacy`, `needsReview = true`; every review reason is in the
 * file's `clearReasons`; `quantity > 0`; linked to KeyCRM (`keycrmOfferId`);
 * the `model` asked for is exactly one model by `skuPrefix`. Otherwise — a plan
 * line with the reason and the card is not touched.
 *
 * The patch: the model (when asked), no reasons, `needsReview = false`, status
 * `in_stock` (Р58 «+»: quantity > 0 and the KeyCRM link are checked above;
 * owner 19.12 — the file carries no Prom export). The article, previousSkus,
 * alsoFits, price and everything else are never touched — the KeyCRM and Prom
 * links hold on the article. A card already open with the asked model plans
 * nothing («без змін»), so a repeated run does nothing.
 */

/** The data file (`scripts/apply-open-hidden-1912.json`). */
export type OpenHiddenFile = {
  clearReasons: string[]
  items: OpenItem[]
}

export type OpenItem = {
  sku: string
  /** `skuPrefix` of the model to move the card to; absent — keep the model. */
  model?: string | null
}

/** The card as it is in the base (model as its skuPrefix). */
export type SiteCard = {
  sku: string
  name: string
  status: string
  lifecycle: string | null
  needsReview: boolean
  reasons: string[]
  quantity: number
  keycrmOfferId: number | null
  /** skuPrefix of the card's model; null — no model. */
  model: string | null
  /** The part type needs a side and the card has none: the save will refuse. */
  sideMissing: boolean
}

export type OpenPatch = {
  /** skuPrefix of the new model (the script turns it into the model id). */
  model?: string
  reviewReasons: string[]
  needsReview: false
  status: 'in_stock'
}

export type PlanKind = 'open' | 'unchanged' | 'refused'

export type ItemPlan = {
  sku: string
  kind: PlanKind
  name: string | null
  lines: string[]
  patch: OpenPatch | null
}

export const OPEN_STATUS = 'in_stock' as const

/**
 * Plan one item. `card` — null when no card has this exact sku; `modelMatches`
 * — how many models have the asked `skuPrefix` (ignored without `item.model`).
 */
export function planItem(
  card: SiteCard | null,
  item: OpenItem,
  ctx: { clearReasons: readonly string[]; modelMatches: number },
): ItemPlan {
  const refused = (name: string | null, why: string): ItemPlan => ({
    sku: item.sku,
    kind: 'refused',
    name,
    lines: [`not touched: ${why}`],
    patch: null,
  })
  if (!card) return refused(null, 'no card with this exact sku')

  const target = item.model ?? null
  const modelLine = `model ${card.model ?? '—'} → ${target ?? card.model ?? '—'}`
  const statusLine = (to: string) => `status ${card.status} → ${to}`

  // Already open (a repeated run): no review, not hidden, the asked model.
  if (
    card.status !== 'hidden' &&
    !card.needsReview &&
    card.reasons.length === 0 &&
    (target == null || target === card.model)
  )
    return {
      sku: card.sku,
      kind: 'unchanged',
      name: card.name,
      lines: ['без змін — already open', modelLine, statusLine(card.status)],
      patch: null,
    }

  if (card.status !== 'hidden') return refused(card.name, `status is ${card.status}, not hidden`)
  if (card.lifecycle !== 'legacy')
    return refused(card.name, `lifecycle is ${card.lifecycle ?? '—'}, not legacy`)
  if (!card.needsReview) return refused(card.name, 'needsReview is off')
  const foreign = card.reasons.filter((r) => !ctx.clearReasons.includes(r))
  if (foreign.length)
    return refused(card.name, `review reasons not allowed to clear: ${foreign.join(', ')}`)
  if (!(card.quantity > 0)) return refused(card.name, `quantity is ${card.quantity}`)
  if (card.keycrmOfferId == null)
    return refused(card.name, 'not linked to KeyCRM (no keycrmOfferId)')
  if (target != null && ctx.modelMatches !== 1)
    return refused(
      card.name,
      ctx.modelMatches === 0
        ? `no model with skuPrefix ${target}`
        : `${ctx.modelMatches} models with skuPrefix ${target}`,
    )

  const patch: OpenPatch = { reviewReasons: [], needsReview: false, status: OPEN_STATUS }
  if (target != null && target !== card.model) patch.model = target
  const lines = [
    modelLine,
    statusLine(OPEN_STATUS),
    `review reasons cleared: ${card.reasons.length ? card.reasons.join(', ') : '—'}`,
  ]
  if (card.sideMissing)
    lines.push('warning: the part type needs a side, the card has none — the save will refuse')
  return { sku: card.sku, kind: 'open', name: card.name, lines, patch }
}
