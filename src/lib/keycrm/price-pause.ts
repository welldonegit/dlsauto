/**
 * The price pause (owner 18.12, STAGE_PRICE_SYNC_1 step 2): a round of KeyCRM
 * prices with more than 50 changes is not applied — its list waits in the
 * service global `price-pause` for a person (admin / manager), who applies it
 * with «Застосувати ціни з KeyCRM». A later round before that replaces the list
 * (never adds to it); a round within the limit applies its own changes and
 * clears a stale list. Telegram — once per pause, when the list appears.
 */
import type { Payload } from 'payload'
import type { Pool } from 'pg'

import { applyPriceChanges, type PriceChange } from './prices'

export const PRICE_PAUSE_SLUG = 'price-pause'

export type PausedItem = Pick<PriceChange, 'productId' | 'sku' | 'offerId' | 'from' | 'to'>

export type PauseState = {
  items: PausedItem[]
  foundAt: string | null
  appliedAt: string | null
  appliedCount: number | null
}

/** Minimal Payload surface (tests pass a fake). */
export type PauseStore = Pick<Payload, 'findGlobal' | 'updateGlobal'>

function asItems(v: unknown): PausedItem[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
    .map((x) => ({
      productId: Number(x.productId),
      sku: String(x.sku ?? ''),
      offerId: Number(x.offerId),
      from: Number(x.from),
      to: Number(x.to),
    }))
    .filter((x) => Number.isInteger(x.productId) && Number.isFinite(x.to))
}

export async function readPause(store: PauseStore): Promise<PauseState> {
  const g = (await store.findGlobal({
    slug: PRICE_PAUSE_SLUG,
    depth: 0,
    overrideAccess: true,
  })) as unknown as Record<string, unknown>
  return {
    items: asItems(g?.items),
    foundAt: (g?.foundAt as string | null) ?? null,
    appliedAt: (g?.appliedAt as string | null) ?? null,
    appliedCount: (g?.appliedCount as number | null) ?? null,
  }
}

async function write(store: PauseStore, data: Record<string, unknown>): Promise<void> {
  await store.updateGlobal({ slug: PRICE_PAUSE_SLUG, data, depth: 0, overrideAccess: true })
}

/**
 * Keep the round's list (replacing any older one). `first` — there was no list
 * before, so this is a new pause and the managers are told.
 */
export async function savePause(
  store: PauseStore,
  changes: PriceChange[],
  now = new Date(),
): Promise<{ first: boolean }> {
  const before = await readPause(store)
  const items: PausedItem[] = changes.map(({ productId, sku, offerId, from, to }) => ({
    productId,
    sku,
    offerId,
    from,
    to,
  }))
  items.sort((a, b) => a.sku.localeCompare(b.sku))
  await write(store, { items, foundAt: now.toISOString() })
  return { first: before.items.length === 0 }
}

/** A round within the limit: an old list is out of date — drop it. */
export async function clearPause(store: PauseStore): Promise<boolean> {
  const before = await readPause(store)
  if (!before.items.length) return false
  await write(store, { items: [], foundAt: null })
  return true
}

/**
 * «Застосувати ціни з KeyCRM»: write the kept list through Payload (each product
 * checked again: still linked to that offer, not already at the price), then
 * empty the list. The caller drops the cache if it runs outside Next.
 */
export async function applyPause(
  deps: { payload: Pick<Payload, 'update'> & PauseStore; pool: Pool },
  now = new Date(),
): Promise<{ applied: PriceChange[]; skipped: number }> {
  const { items } = await readPause(deps.payload)
  const changes: PriceChange[] = items.map((i) => ({ ...i, slug: null }))
  const r = await applyPriceChanges(deps, changes)
  await write(deps.payload, {
    items: [],
    foundAt: null,
    appliedAt: now.toISOString(),
    appliedCount: r.applied.length,
  })
  return r
}
