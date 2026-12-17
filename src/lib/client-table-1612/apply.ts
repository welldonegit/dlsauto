/**
 * `pnpm apply:client-table-1612` — the client's table of 16.12 on the cards it
 * is uniquely linked to (STAGE_CLIENT_TABLE_1612_OPEN_PROMPT.md, owner 17.12).
 * Pure planning, as `client-1612/apply.ts`: `planCard` takes the card as it is
 * in the base and the table's values, and returns plan lines and, when
 * something changes, the patch. The script reads, prints, and with `--write`
 * writes.
 *
 *  - model ← «Авто»; a new model with another prefix → the next free number at
 *    the end of the new prefix (as the site gives a new product its article,
 *    `nextSkuSeq`), the old article → `previousSkus` (301). The old model stays
 *    in alsoFits only when it is a twin of the new one (Р79, `twinsOf`).
 *  - price ← table, only on a card «на перевірці» for `price_from`.
 *  - characteristics and OEM are added where empty; a filled value is never
 *    overwritten — a different one is a plan line.
 *  - the review reasons the table closes (`model`, `price_from`) are removed;
 *    none left → the card is opened with the Prom import's status (Р58) from the
 *    export of 20.11. Other reasons left → stays hidden, the plan says why.
 *  - a card linked to KeyCRM whose article would change is not touched (ask).
 * Name, description, quantity, photos are never touched. A repeated run plans
 * nothing.
 */
import { resolveAvailability } from '@/integrations/prom/availability'
import { twinsOf, type ModelLite } from '@/integrations/prom/model'
import { normalizeOem } from '@/lib/rules/oem'
import { hidesUntilReview } from '@/lib/rules/review'
import { formatSku, mergePreviousSkus, nextSkuSeq } from '@/lib/rules/sku'

export type SpecRow = { id?: string | null; key: string; label: string; value: string }
export type OemRow = { id?: string | null; number: string }

/** One card of the data file (`scripts/apply-client-table-1612.json`). */
export type TableCard = {
  sku: string
  row: string
  /** Model slug from «Авто»; null — not filled. */
  model: string | null
  price: number | null
  specs: { key: string; label: string; value: string }[]
  oem: string[]
  /** Prom export of 20.11 by promId: «Наявність», «Кількість» as they are. */
  prom: { id: string; avail: string; qty: string } | null
}

/** The card as it is in the base (model, alsoFits as slugs). */
export type SiteCard = {
  sku: string
  status: string
  needsReview: boolean
  reasons: string[]
  model: string | null
  alsoFits: string[]
  price: number | null
  specValues: SpecRow[]
  oem: OemRow[]
  previousSkus: string[]
  keycrmOfferId: number | null
  /** The part type needs a side and the card has none: it cannot leave review. */
  sideMissing: boolean
}

export type CardPatch = {
  sku?: string
  previousSkus?: string[]
  model?: string
  alsoFits?: string[]
  price?: number
  specValues?: SpecRow[]
  oem?: OemRow[]
  reviewReasons?: string[]
  needsReview?: boolean
  status?: 'in_stock' | 'sold'
}

export type PlanLine = { status: 'change' | 'keep' | 'skip'; text: string }

export type CardPlan = {
  sku: string
  lines: PlanLine[]
  patch: CardPatch | null
  /** Hidden «на перевірці» now and opened by this plan. */
  opens: boolean
  /** Hidden «на перевірці» now and stays hidden: why. */
  staysHidden: string | null
}

/** Reasons the table can close and what it needs for that. */
const CLOSES: Record<string, (t: TableCard) => boolean> = {
  model: (t) => t.model != null,
  price_from: (t) => t.price != null,
}

/**
 * The next free article at the end of `prefix`, as the site gives one to a new
 * product (Products hook): above every current article, every article once
 * given to an import row and every article a product had before (17.12).
 */
export function nextFreeSku(
  prefix: string,
  existing: Iterable<string>,
  issued: Iterable<string>,
  previous: Iterable<string> = [],
) {
  return formatSku(prefix, nextSkuSeq(prefix, existing, issued, previous))
}

/** Prom import status (Р58) from the export's availability. */
export function promStatus(prom: TableCard['prom']): 'in_stock' | 'sold' | null {
  if (!prom) return null
  const a = resolveAvailability(prom.avail, prom.qty)
  if (a.reasons.length) return null
  return a.status === 'sold' ? 'sold' : 'in_stock'
}

const same = (a: string, b: string) => a.trim() === b.trim()

/**
 * Plan one card. `newSku` — the article the caller found for the new model's
 * prefix (null when the prefix does not change); `models` — the reference list
 * with twins (as the Prom import has it).
 */
export function planCard(
  card: SiteCard,
  t: TableCard,
  ctx: { models: ModelLite[]; newSku: string | null },
): CardPlan {
  const lines: PlanLine[] = []
  const patch: CardPatch = {}
  const onReview = card.status === 'hidden' && card.needsReview

  // ---- model, article
  const modelChange = t.model != null && t.model !== card.model
  const skuChange = modelChange && ctx.newSku != null && ctx.newSku !== card.sku
  if (skuChange && card.keycrmOfferId != null)
    return {
      sku: card.sku,
      lines: [
        {
          status: 'skip',
          text: `linked to KeyCRM (offer ${card.keycrmOfferId}) and the article would change ${card.sku} → ${ctx.newSku}: not touched, ask the owner`,
        },
      ],
      patch: null,
      opens: false,
      staysHidden: onReview ? 'KeyCRM link, article change — ask' : null,
    }
  if (modelChange) {
    patch.model = t.model!
    lines.push({ status: 'change', text: `model ${card.model ?? '—'} → ${t.model}` })
    if (skuChange) {
      patch.sku = ctx.newSku!
      patch.previousSkus = mergePreviousSkus(card.previousSkus, card.sku, ctx.newSku!)
      lines.push({
        status: 'change',
        text: `article ${card.sku} → ${ctx.newSku} (old → previousSkus)`,
      })
    }
    const gen = ctx.models.find((m) => m.slug === t.model)
    const twins = gen ? twinsOf(gen, ctx.models).map((m) => m.slug) : []
    let also = card.alsoFits.filter((s) => s !== t.model)
    if (card.model && twins.includes(card.model)) {
      if (!also.includes(card.model)) also = [...also, card.model]
      lines.push({
        status: 'change',
        text: `old model ${card.model} — a twin, stays in «Також підходить»`,
      })
    } else if (card.model)
      lines.push({
        status: 'keep',
        text: `old model ${card.model} — not a twin, not kept in «Також підходить»`,
      })
    if (also.join('|') !== card.alsoFits.join('|')) {
      patch.alsoFits = also
      lines.push({
        status: 'change',
        text: `alsoFits [${card.alsoFits.join(', ')}] → [${also.join(', ')}]`,
      })
    }
  }

  // ---- price
  if (t.price != null && t.price !== card.price) {
    if (card.reasons.includes('price_from')) {
      patch.price = t.price
      lines.push({ status: 'change', text: `price ${card.price ?? '—'} → ${t.price} (was «від»)` })
    } else
      lines.push({
        status: 'keep',
        text: `price: card ${card.price}, table ${t.price} — not changed`,
      })
  }

  // ---- characteristics
  const specs = card.specValues.map((s) => ({ ...s }))
  let specsChanged = false
  for (const s of t.specs) {
    const cur = specs.find((x) => x.key === s.key)
    if (cur && cur.value.trim()) {
      if (!same(cur.value, s.value))
        lines.push({
          status: 'keep',
          text: `«${cur.label}»: card «${cur.value}», table «${s.value}» — not changed`,
        })
      continue
    }
    if (cur) cur.value = s.value
    else specs.push({ id: null, key: s.key, label: s.label, value: s.value })
    specsChanged = true
    lines.push({ status: 'change', text: `«${s.label}» — → ${s.value}` })
  }
  if (specsChanged) patch.specValues = specs

  // ---- OEM
  if (t.oem.length) {
    const have = card.oem.map((o) => normalizeOem(o.number)).filter(Boolean)
    if (!have.length) {
      patch.oem = t.oem.map((number) => ({ id: null, number }))
      lines.push({ status: 'change', text: `OEM — → ${t.oem.join('; ')}` })
    } else {
      const missing = t.oem.filter((n) => !have.includes(normalizeOem(n)))
      if (missing.length)
        lines.push({
          status: 'keep',
          text: `OEM: card ${card.oem.map((o) => o.number).join('; ')}, table ${t.oem.join('; ')} — not changed`,
        })
    }
  }

  // ---- review, status
  let opens = false
  let staysHidden: string | null = null
  const closed = card.reasons.filter((r) => CLOSES[r]?.(t))
  const left = card.reasons.filter((r) => !closed.includes(r))
  if (closed.length) {
    const open = onReview && !hidesUntilReview(left)
    const status = promStatus(t.prom)
    if (card.sideMissing && !left.length) {
      staysHidden = 'the part type needs a side, the card has none'
      lines.push({ status: 'skip', text: `review: ${staysHidden} — reasons kept, stays hidden` })
    } else if (open && status == null) {
      staysHidden = 'no Prom status (promId not in the export 20.11 or «під замовлення»)'
      lines.push({ status: 'skip', text: `review: ${staysHidden} — reasons kept, stays hidden` })
    } else {
      patch.reviewReasons = left
      patch.needsReview = left.length > 0
      lines.push({
        status: 'change',
        text: `review reasons [${card.reasons.join(', ')}] → [${left.join(', ')}]`,
      })
      if (open) {
        patch.status = status!
        opens = true
        lines.push({ status: 'change', text: `status hidden → ${status} (Prom export 20.11, Р58)` })
      } else if (onReview) {
        staysHidden = `reasons left: ${left.join(', ')}`
        lines.push({ status: 'keep', text: `stays hidden — ${staysHidden}` })
      }
    }
  } else if (onReview) {
    staysHidden = `reasons not closed by the table: ${card.reasons.join(', ')}`
    lines.push({ status: 'keep', text: `stays hidden — ${staysHidden}` })
  }

  return {
    sku: card.sku,
    lines,
    patch: Object.keys(patch).length ? patch : null,
    opens,
    staysHidden,
  }
}
