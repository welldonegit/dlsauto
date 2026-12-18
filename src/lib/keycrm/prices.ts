/**
 * Prices from KeyCRM (contract: «отримання цін і залишків»; CATALOG_PLAN Р92,
 * STAGE_PRICE_SYNC_0B / 1). KeyCRM has no webhook or trigger for «Вартість» and
 * no filter by change time, so the worker reads `GET /offers` one page per tick
 * (a round over all pages ≈ 10 min) plus the price of the 30-min reconcile rows.
 *
 * Rules:
 *  - only a product linked to the offer (`keycrmOfferId` = offer id); a product
 *    linked to another offer of the same sku is the re-link's business (relink.ts);
 *  - an archived offer, a «Вартість» ≤ 0 or with kopecks → skipped, one log line;
 *  - only a price that differs from the site's is a change;
 *  - changes are collected over the whole round (latest read wins) and applied at
 *    its end: ≤ {@link PRICE_PAUSE_LIMIT} → written through Payload (hooks: the
 *    Prom queue; the caller drops the web cache), more → nothing is written, the
 *    list waits for a person (owner 18.12: «круг не применяет»).
 * Unlinked products (drafts, «Очікує KeyCRM») keep the site's price — it reaches
 * KeyCRM in the file (Р89).
 */
import type { Payload } from 'payload'
import type { Pool } from 'pg'

/** More changes than this in one round → pause for confirmation (owner 18.12). */
export const PRICE_PAUSE_LIMIT = 50

/** One KeyCRM price read: an `/offers` row or an `/offers/stocks` row. */
export type KeycrmPriceRow = {
  id: number
  sku: string | null
  price?: unknown
  /** Known from `/offers`; stock rows do not carry it. */
  archived?: boolean
}

export type LinkedProduct = {
  id: number
  sku: string
  slug: string | null
  price: number
  offerId: number
}

export type PriceChange = {
  productId: number
  sku: string
  slug: string | null
  offerId: number
  from: number
  to: number
}

export type PriceSkipReason = 'archived' | 'not_positive' | 'fractional'

export type PriceSkip = {
  productId: number
  sku: string
  offerId: number
  reason: PriceSkipReason
  value: unknown
}

export type PriceDiff = {
  changes: PriceChange[]
  skipped: PriceSkip[]
  /** Products whose KeyCRM price equals the site's (cancels an earlier change). */
  same: number[]
}

export const SKIP_LABEL: Record<PriceSkipReason, string> = {
  archived: 'архівна картка KeyCRM',
  not_positive: '«Вартість» порожня або ≤ 0',
  fractional: '«Вартість» з копійками',
}

/** «Вартість» as the site takes it: a whole number of hryvnias > 0. */
export function keycrmPrice(
  v: unknown,
): { ok: true; price: number } | { ok: false; reason: 'not_positive' | 'fractional' } {
  const n =
    typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: 'not_positive' }
  if (!Number.isInteger(n)) return { ok: false, reason: 'fractional' }
  return { ok: true, price: n }
}

/** KeyCRM rows against the linked products (by offer id). */
export function diffPrices(
  rows: KeycrmPriceRow[],
  linked: ReadonlyMap<number, LinkedProduct>,
): PriceDiff {
  const out: PriceDiff = { changes: [], skipped: [], same: [] }
  for (const r of rows) {
    const p = linked.get(r.id)
    if (!p) continue
    const base = { productId: p.id, sku: p.sku, offerId: r.id }
    if (r.archived) {
      out.skipped.push({ ...base, reason: 'archived', value: r.price })
      continue
    }
    const k = keycrmPrice(r.price)
    if (!k.ok) {
      out.skipped.push({ ...base, reason: k.reason, value: r.price })
      continue
    }
    if (k.price === p.price) out.same.push(p.id)
    else out.changes.push({ ...base, slug: p.slug, from: p.price, to: k.price })
  }
  return out
}

/**
 * The changes of one round, one per product, the latest read winning (a page
 * and a reconcile row may both see a product; KeyCRM may change in between).
 */
export class PriceRound {
  private changes = new Map<number, PriceChange>()
  private skipped = new Map<number, PriceSkip>()

  add(d: PriceDiff): void {
    for (const id of d.same) {
      this.changes.delete(id)
      this.skipped.delete(id)
    }
    for (const s of d.skipped) {
      this.changes.delete(s.productId)
      this.skipped.set(s.productId, s)
    }
    for (const c of d.changes) {
      this.skipped.delete(c.productId)
      this.changes.set(c.productId, c)
    }
  }

  get size(): number {
    return this.changes.size
  }

  /** What the round found; the round starts empty again. */
  take(): { changes: PriceChange[]; skipped: PriceSkip[] } {
    const out = { changes: [...this.changes.values()], skipped: [...this.skipped.values()] }
    this.changes.clear()
    this.skipped.clear()
    return out
  }
}

export type RoundDecision = 'none' | 'apply' | 'pause'

export function decideRound(changes: number, limit = PRICE_PAUSE_LIMIT): RoundDecision {
  if (changes === 0) return 'none'
  return changes > limit ? 'pause' : 'apply'
}

// ---------------------------------------------------------------- database

/** Products linked to these KeyCRM offers, by offer id. */
export async function loadLinked(
  pool: Pool,
  offerIds: number[],
): Promise<Map<number, LinkedProduct>> {
  const out = new Map<number, LinkedProduct>()
  if (!offerIds.length) return out
  const { rows } = await pool.query<{
    id: number
    sku: string
    slug: string | null
    price: string | number | null
    keycrm_offer_id: string | number
  }>(
    `SELECT id, sku, slug, price, keycrm_offer_id FROM products
      WHERE keycrm_offer_id = ANY($1::numeric[]) ORDER BY id`,
    [offerIds],
  )
  for (const r of rows) {
    const offerId = Number(r.keycrm_offer_id)
    if (out.has(offerId)) continue
    out.set(offerId, {
      id: r.id,
      sku: r.sku,
      slug: r.slug,
      price: Number(r.price ?? 0),
      offerId,
    })
  }
  return out
}

/** Minimal Payload surface the writer needs (tests pass a fake). */
export type PriceWriter = Pick<Payload, 'update'>

/**
 * Write the changes: each product is checked again right before (still linked
 * to that offer, price not already the target) and updated through Payload —
 * its hooks queue the price for Prom. Returns what was written.
 */
export async function applyPriceChanges(
  deps: { payload: PriceWriter; pool: Pool },
  changes: PriceChange[],
  log: (level: 'info' | 'warn', msg: string) => void = () => {},
): Promise<{ applied: PriceChange[]; skipped: number }> {
  const applied: PriceChange[] = []
  let skipped = 0
  for (const c of changes) {
    const { rows } = await deps.pool.query<{
      price: string | number | null
      keycrm_offer_id: string | number | null
    }>(`SELECT price, keycrm_offer_id FROM products WHERE id = $1`, [c.productId])
    const cur = rows[0]
    if (!cur || Number(cur.keycrm_offer_id) !== c.offerId || Number(cur.price) === c.to) {
      skipped += 1
      continue
    }
    try {
      await deps.payload.update({
        collection: 'products',
        id: c.productId,
        data: { price: c.to },
        depth: 0,
        overrideAccess: true,
      })
      applied.push({ ...c, from: Number(cur.price) })
    } catch (e) {
      skipped += 1
      log('warn', `price ${c.sku}: not written — ${String(e)}`)
    }
  }
  return { applied, skipped }
}
