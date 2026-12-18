/**
 * Prices from KeyCRM — the worker side (Р92, STAGE_PRICE_SYNC_1; rules —
 * src/lib/keycrm/prices.ts). Behind `PRICE_FROM_KEYCRM=true` and KeyCRM on.
 *
 * Every 20 s one page `GET /offers?limit=50&sort=id` (≈ 29 pages, a round
 * ≈ 10 min, 3 requests a minute on the shared limiter, Р22); the 30-min and the
 * nightly reconcile add the price of their rows ({@link addReconcilePrices}).
 * At the end of a round: ≤ 50 changes → written; more → not written, kept for a
 * person. A page that fails is read again next tick; ~3 rounds in a row without
 * a read → one Telegram message until KeyCRM answers again.
 * State is in memory: a restart starts a new round.
 */
import { log } from '@/integrations/http'
import { getOffers, keycrmConfig, type OfferStock } from '@/integrations/keycrm'
import { priceReadFailedMessage } from '@/integrations/telegram/messages'
import { pgPool, stockTags } from '@/lib/keycrm/db'
import {
  applyPriceChanges,
  decideRound,
  diffPrices,
  loadLinked,
  PriceRound,
  SKIP_LABEL,
  type KeycrmPriceRow,
  type PriceChange,
  type PriceSkip,
} from '@/lib/keycrm/prices'
import { revalidateFromWorker } from '@/lib/keycrm/revalidate'
import { getPayloadClient } from '@/lib/payload'
import { isPriceFromKeycrm } from '@/lib/prices/config'
import { enqueueTelegram } from '@/lib/telegram/outbox'

import { kc } from './keycrm'

const SCOPE = 'keycrm-prices'
export const PRICE_PAGE_MS = 20_000
/** Rounds in a row without a read before the Telegram message. */
const FAILED_ROUNDS_ALERT = 3

const round = new PriceRound()
const state = {
  page: 1,
  pagesPerRound: 29,
  failStreak: 0,
  alerted: false,
  /** Offers seen archived in `/offers` (stock rows do not say). */
  archived: new Set<number>(),
}

/** For tests: start over. */
export function resetPriceState(): void {
  round.take()
  Object.assign(state, {
    page: 1,
    pagesPerRound: 29,
    failStreak: 0,
    alerted: false,
    archived: new Set<number>(),
  })
}

const enabled = () => isPriceFromKeycrm() && keycrmConfig().enabled

/** Add KeyCRM rows to the current round (pages and reconcile rows alike). */
async function addRows(rows: KeycrmPriceRow[]): Promise<void> {
  if (!rows.length) return
  const payload = await getPayloadClient()
  const linked = await loadLinked(
    pgPool(payload),
    rows.map((r) => r.id),
  )
  round.add(diffPrices(rows, linked))
}

/** The 30-min / nightly reconcile hands its `/offers/stocks` rows here. */
export async function addReconcilePrices(rows: OfferStock[]): Promise<void> {
  if (!enabled()) return
  try {
    await addRows(
      rows.map((r) => ({
        id: r.id,
        sku: r.sku,
        price: r.price,
        archived: state.archived.has(r.id),
      })),
    )
  } catch (e) {
    log(SCOPE, 'warn', `reconcile prices not taken: ${String(e)}`)
  }
}

function logSkipped(skipped: PriceSkip[]): void {
  if (!skipped.length) return
  const by = new Map<string, string[]>()
  for (const s of skipped) {
    const list = by.get(s.reason) ?? []
    list.push(`${s.sku} (${String(s.value)})`)
    by.set(s.reason, list)
  }
  for (const [reason, list] of by)
    log(
      SCOPE,
      'warn',
      `skipped ${list.length} — ${SKIP_LABEL[reason as PriceSkip['reason']]}: ${list.slice(0, 20).join(', ')}`,
    )
}

/** What to do with a round over the limit (set by the pause, step 2). */
export type PauseHandler = (changes: PriceChange[]) => Promise<void>
let onPause: PauseHandler = async (changes) => {
  log(SCOPE, 'warn', `round: ${changes.length} changes > limit — not applied`)
}
export function setPauseHandler(h: PauseHandler): void {
  onPause = h
}

/** End of a round: apply or pause. */
export async function finishRound(): Promise<{ decision: string; applied: number }> {
  const { changes, skipped } = round.take()
  logSkipped(skipped)
  const decision = decideRound(changes.length)
  if (decision === 'pause') {
    await onPause(changes)
    return { decision, applied: 0 }
  }
  let applied = 0
  if (decision === 'apply') {
    const payload = await getPayloadClient()
    const r = await applyPriceChanges({ payload, pool: pgPool(payload) }, changes, (l, m) =>
      log(SCOPE, l, m),
    )
    applied = r.applied.length
    if (applied) {
      await revalidateFromWorker(stockTags(r.applied))
      log(
        SCOPE,
        'info',
        `round: ${applied} prices written — ${r.applied
          .slice(0, 30)
          .map((c) => `${c.sku} ${c.from}→${c.to}`)
          .join(', ')}`,
      )
    }
  }
  log(SCOPE, 'info', `round done: ${changes.length} changes, ${applied} written`)
  return { decision, applied }
}

/** One tick: one page of `/offers`. */
export async function runKeycrmPricePage(): Promise<void> {
  if (!enabled()) return
  const cfg = keycrmConfig()
  let res: Awaited<ReturnType<typeof getOffers>>
  try {
    res = await getOffers(kc(cfg), { page: state.page, sort: 'id', product: false })
  } catch (e) {
    state.failStreak += 1
    log(SCOPE, 'warn', `page ${state.page} not read (${state.failStreak} in a row): ${String(e)}`)
    if (!state.alerted && state.failStreak >= FAILED_ROUNDS_ALERT * state.pagesPerRound) {
      state.alerted = true
      const minutes = Math.round((state.failStreak * PRICE_PAGE_MS) / 60_000)
      const payload = await getPayloadClient()
      await enqueueTelegram(payload, {
        kind: 'prices',
        refId: `read-${Date.now()}`,
        text: priceReadFailedMessage({ minutes, at: new Date() }),
      })
    }
    return
  }
  if (state.alerted) log(SCOPE, 'info', 'KeyCRM answers again')
  state.failStreak = 0
  state.alerted = false

  const data = res?.data ?? []
  for (const o of data) {
    if (o.is_archived) state.archived.add(o.id)
    else state.archived.delete(o.id)
  }
  await addRows(
    data.map((o) => ({ id: o.id, sku: o.sku, price: o.price, archived: o.is_archived === true })),
  )
  const perPage = Number(res?.per_page) || 50
  const total = Number(res?.total) || 0
  if (total) state.pagesPerRound = Math.max(1, Math.ceil(total / perPage))
  const last = !data.length || Number(res?.current_page ?? state.page) * perPage >= total
  if (!last) {
    state.page += 1
    return
  }
  state.page = 1
  await finishRound()
}
