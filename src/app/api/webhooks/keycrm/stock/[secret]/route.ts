import { NextResponse } from 'next/server'

import { log } from '@/integrations/http'
import {
  applyStockRows,
  keycrmConfig,
  parseStockWebhook,
  secretMatches,
} from '@/integrations/keycrm'
import { pgPool, pgStockStore, stockTags } from '@/lib/keycrm/db'
import { revalidateNow } from '@/lib/keycrm/revalidate'
import { getPayloadClient } from '@/lib/payload'

/**
 * KeyCRM stock webhook (stage 6 §5, KEYCRM_PLAN §2.4). KeyCRM cannot add headers
 * here, so the secret is the last path segment — compared in constant time; wrong,
 * unset, or KeyCRM switched off → 404. Body: `[{ offer_id, sku, in_stock,
 * in_reserve }]`, absolute values → applied by the stock rule (no double count
 * with the local hold, stock-rule.ts). Product: keycrmOfferId → sku → previousSkus;
 * unknown → logged, still 2xx. 2xx only after the write; then the products cache
 * is dropped (`{ expire: 0 }`, ADR 0009). Availability («Продано» /
 * «Заброньовано») follows from quantity/inReserve (Р19/Р39).
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE })

export async function POST(request: Request, ctx: { params: Promise<{ secret: string }> }) {
  const cfg = keycrmConfig()
  const { secret } = await ctx.params
  if (!cfg.enabled || !secretMatches(secret, cfg.stockWebhookSecret)) return notFound()

  const body = await request.json().catch(() => undefined)
  const rows = parseStockWebhook(body)
  if (!rows) {
    log('keycrm', 'warn', 'stock webhook: bad body')
    return NextResponse.json({ error: 'bad payload' }, { status: 400, headers: NO_STORE })
  }

  const payload = await getPayloadClient()
  try {
    const res = await applyStockRows(pgStockStore(pgPool(payload)), rows)
    // Batch 26: a new product opened by this stock is a change of the site too.
    if (res.changed.length || res.opened.length)
      revalidateNow(stockTags([...res.changed, ...res.opened]))
    if (res.opened.length || res.noStock.length) {
      log(
        'keycrm',
        'info',
        `stock webhook: opened ${res.opened.map((o) => o.sku).join(', ') || '—'}; no stock ${res.noStock.join(', ') || '—'}`,
      )
    }
    if (res.unknown.length) {
      log('keycrm', 'warn', `stock webhook: unknown ${res.unknown.slice(0, 20).join(', ')}`)
    }
    log(
      'keycrm',
      'info',
      `stock webhook: ${rows.length} rows, ${res.changed.length} changed, ${res.unknown.length} unknown`,
    )
    return NextResponse.json({ ok: true }, { headers: NO_STORE })
  } catch (err) {
    // Not written → 5xx, so a retry (if KeyCRM makes one) can succeed; the
    // reconcile is the safety net either way (Р23).
    log('keycrm', 'error', `stock webhook failed: ${String(err)}`)
    return NextResponse.json({ error: 'server' }, { status: 500, headers: NO_STORE })
  }
}
