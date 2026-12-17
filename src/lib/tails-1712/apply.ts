/**
 * `pnpm apply:tails-1712` — the data part of docs/stages/STAGE_TAILS_1712_PROMPT.md.
 * Pure planners here; the script reads the base and writes.
 *
 *  1) Articles given again (owner 17.12). Three cards moved B2500 → FR98 kept
 *     B2500-0001…0003 in `previousSkus`, and the next import gave B2500-0001/0002
 *     to new drafts. A product whose article is in ANOTHER product's
 *     `previousSkus`: a never-published draft with no KeyCRM link gets the next
 *     free number of its prefix (its old article is NOT kept in `previousSkus`
 *     — it still leads to the other product); anything else is only shown.
 */
import { parseSku } from '@/lib/rules/sku'

export type PlanLine = { area: string; status: 'change' | 'done' | 'skipped'; text: string }

// ----------------------------------------------------------------- articles

export type SkuProduct = {
  id: number
  sku: string
  previousSkus: string[]
  lifecycle: string | null
  firstPublishedAt: string | null
  keycrmOfferId: number | string | null
  keycrmProductId: number | string | null
}

export type SkuClash = {
  product: SkuProduct
  /** Products that had this article before. */
  owners: SkuProduct[]
}

/** Products whose current article is in another product's `previousSkus`. */
export function findSkuClashes(products: SkuProduct[]): SkuClash[] {
  const byOld = new Map<string, SkuProduct[]>()
  for (const p of products)
    for (const old of p.previousSkus) {
      const list = byOld.get(old) ?? []
      list.push(p)
      byOld.set(old, list)
    }
  const out: SkuClash[] = []
  for (const p of products) {
    const owners = (byOld.get(p.sku) ?? []).filter((o) => o.id !== p.id)
    if (owners.length) out.push({ product: p, owners })
  }
  return out.sort((a, b) => a.product.sku.localeCompare(b.product.sku))
}

/** Why the article of `p` may not be changed here; null — it may. */
export function reissueBlocker(p: SkuProduct): string | null {
  if (p.lifecycle !== 'draft') return `not a draft (${p.lifecycle ?? 'no lifecycle'})`
  if (p.firstPublishedAt) return 'was published'
  if (p.keycrmOfferId != null || p.keycrmProductId != null) return 'linked to KeyCRM'
  if (!parseSku(p.sku)) return 'not a model article'
  return null
}

export type SkuPlan = { lines: PlanLine[]; changes: { id: number; from: string; to: string }[] }

/**
 * The plan for the clashes. `nextFree(prefix, taken)` — the next free article of
 * the prefix in the base (the rule of `nextSkuSeq`), above `taken` (given earlier
 * in this run).
 */
export function planSkuClashes(
  clashes: SkuClash[],
  nextFree: (prefix: string, taken: string[]) => string,
): SkuPlan {
  const area = 'articles'
  const lines: PlanLine[] = []
  const changes: SkuPlan['changes'] = []
  const taken = new Map<string, string[]>()
  for (const c of clashes) {
    const p = c.product
    const owners = c.owners.map((o) => o.sku).join(', ')
    const blocker = reissueBlocker(p)
    if (blocker) {
      lines.push({
        area,
        status: 'skipped',
        text: `${p.sku} (id ${p.id}) is also an old article of ${owners} — ${blocker}, shown only`,
      })
      continue
    }
    const prefix = parseSku(p.sku)!.prefix
    const list = taken.get(prefix) ?? []
    const to = nextFree(prefix, list)
    list.push(to)
    taken.set(prefix, list)
    changes.push({ id: p.id, from: p.sku, to })
    lines.push({
      area,
      status: 'change',
      text: `${p.sku} → ${to} (id ${p.id}, never-published draft; ${p.sku} stays an old article of ${owners})`,
    })
  }
  if (!clashes.length)
    lines.push({ area, status: 'done', text: 'no article is another product’s old article' })
  return { lines, changes }
}
