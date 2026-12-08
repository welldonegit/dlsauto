/**
 * Checkout availability check in KeyCRM (DEV_CONTEXT §6 «продажа на сайте» п. 2,
 * Р85). After the local atomic reserve, one GET `/offers/stocks` for the cart
 * skus with a 3 s timeout and no retries, outside the worker queue (it starts
 * only if the process-wide gap has passed). Any failure — KeyCRM off, timeout,
 * error, limiter busy — means «unknown»: the order goes on with the local reserve
 * (KeyCRM being down never breaks an order). A sku KeyCRM does not have is also
 * «unknown». Only a definite «available < qty» counts as sold.
 * Only lines whose product is linked (`offerId` = keycrmOfferId) are asked about
 * (owner 08.12): an unlinked part stays on the local reserve without a request,
 * and a cart with no linked part sends nothing.
 */
import {
  createKeycrmClient,
  getStocks,
  type KeycrmClient,
  keycrmConfig,
  type StockRow,
} from '@/integrations/keycrm'
import { log } from '@/integrations/http'

export type CheckoutCheck =
  { checked: false } | { checked: true; soldSkus: string[]; rows: StockRow[] }

export const CHECKOUT_CHECK_TIMEOUT_MS = 3_000

export async function checkKeycrmAvailability(
  all: { sku: string; qty: number; offerId?: number | null }[],
  deps: { client?: KeycrmClient; env?: NodeJS.ProcessEnv } = {},
): Promise<CheckoutCheck> {
  const cfg = keycrmConfig(deps.env)
  const lines = all.filter((l) => l.offerId != null)
  if (!cfg.enabled || !lines.length || lines.length > 50) return { checked: false }
  const client = deps.client ?? createKeycrmClient({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey })
  try {
    const page = await getStocks(
      client,
      { skus: lines.map((l) => l.sku) },
      { noWait: true, retries: 0, timeoutMs: CHECKOUT_CHECK_TIMEOUT_MS },
    )
    const rows: StockRow[] = (page?.data ?? []).map((o) => ({
      offer_id: o.id,
      sku: o.sku,
      in_stock: o.quantity,
      in_reserve: o.reserve,
    }))
    const bySku = new Map(rows.map((r) => [r.sku ?? '', r]))
    const soldSkus = lines
      .filter((l) => {
        const r = bySku.get(l.sku)
        return r ? Number(r.in_stock) - Number(r.in_reserve) < l.qty : false
      })
      .map((l) => l.sku)
    return { checked: true, soldSkus, rows }
  } catch (err) {
    log(
      'keycrm',
      'warn',
      `checkout check skipped: ${String(err instanceof Error ? err.message : err)}`,
    )
    return { checked: false }
  }
}
