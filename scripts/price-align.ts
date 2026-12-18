import './load-env'

import type { Pool } from 'pg'
import { getPayload } from 'payload'

import config from '../src/payload.config'
import {
  createKeycrmClient,
  getOffers,
  keycrmConfig,
  putOfferPrices,
} from '../src/integrations/keycrm'
import { pickDiffs, planPriceAlign, type AlignOffer } from '../src/lib/keycrm/price-align'

/**
 * `pnpm price:align [--sku=A,B | --write]` (Р92, STAGE_PRICE_SYNC_1 step 6) — the
 * one-off write of the site's prices into the KeyCRM cards, BEFORE prices start
 * coming from KeyCRM (DEPLOY «Включення передачі цін»). Linked products only
 * (`keycrmOfferId`), by offer id.
 *  - no flag: the plan — reads every KeyCRM offer (`GET /offers`, ≈ 29 requests),
 *    lists «KeyCRM → сайт» differences; nothing is written (read-only client);
 *  - `--sku=A,B`: writes those articles only (a trial on 1–2);
 *  - `--write`: writes every difference in one `PUT /offers` (≤ 10 000; 202).
 * A repeat plan after the write shows 0 (KeyCRM may need a few seconds).
 * Run it in the worker container. The site is not changed.
 */
function arg(name: string): string | undefined {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`))
  return a ? a.slice(name.length + 3) : undefined
}

async function main(): Promise<void> {
  const skuArg = arg('sku')
  const skus = skuArg
    ? skuArg
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null
  const write = process.argv.includes('--write') || Boolean(skus?.length)
  if (process.argv.includes('--write') && skus) throw new Error('--write або --sku, не разом')

  const cfg = keycrmConfig()
  if (!cfg.apiKey) throw new Error('KEYCRM_API_KEY не задано')
  const client = createKeycrmClient({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, readOnly: !write })

  const offers: AlignOffer[] = []
  for (let page = 1; page < 1000; page += 1) {
    const res = await getOffers(client, { page, sort: 'id', product: false })
    const data = res?.data ?? []
    offers.push(
      ...data.map((o) => ({
        id: o.id,
        sku: o.sku,
        price: o.price,
        archived: o.is_archived === true,
      })),
    )
    process.stdout.write(`\rKeyCRM: прочитано ${offers.length}/${res?.total ?? '?'}`)
    if (!data.length || page * (res.per_page || 50) >= (res.total ?? 0)) break
  }
  console.log()

  const payload = await getPayload({ config })
  const pool = (payload.db as unknown as { pool: Pool }).pool
  const { rows } = await pool.query<{
    id: number
    sku: string
    price: string
    keycrm_offer_id: string
  }>(
    `SELECT id, sku, price, keycrm_offer_id FROM products WHERE keycrm_offer_id IS NOT NULL ORDER BY sku`,
  )
  const plan = planPriceAlign(
    rows.map((r) => ({
      id: r.id,
      sku: r.sku,
      price: Number(r.price),
      offerId: Number(r.keycrm_offer_id),
    })),
    offers,
  )

  const out: string[] = []
  out.push(`\n==================== price:align — ${write ? 'ЗАПИС' : 'ПЛАН'} ====================`)
  out.push(`KeyCRM офферів: ${offers.length}; товарів сайту, пов'язаних з KeyCRM: ${rows.length}`)
  out.push(`ціна однакова: ${plan.same}`)
  out.push(`розбіжність (KeyCRM → сайт): ${plan.diffs.length}`)
  for (const d of plan.diffs)
    out.push(
      `  ${d.sku.padEnd(12)} offer ${String(d.offerId).padEnd(6)} ${String(d.keycrm)} → ${d.site}`,
    )
  if (plan.missing.length)
    out.push(
      `немає в KeyCRM (offer id): ${plan.missing.map((m) => `${m.sku} ${m.offerId}`).join(', ')}`,
    )
  if (plan.archived.length)
    out.push(`архівна картка — не пишемо: ${plan.archived.map((m) => m.sku).join(', ')}`)
  if (plan.badSite.length)
    out.push(
      `ціна сайту не ціле > 0 — не пишемо: ${plan.badSite.map((m) => `${m.sku} ${m.price}`).join(', ')}`,
    )
  out.push('==========================================================\n')
  console.log(out.join('\n'))

  if (!write) {
    console.log('[price:align] план: нічого не записано. Проба — --sku=A,B; усі — --write.')
    return
  }
  const chosen = pickDiffs(plan.diffs, skus)
  if (skus) {
    const unknown = skus.filter((s) => !plan.diffs.some((d) => d.sku === s))
    if (unknown.length)
      console.log(`[price:align] без розбіжності або не знайдено: ${unknown.join(', ')}`)
  }
  if (!chosen.length) {
    console.log('[price:align] записувати нічого.')
    return
  }
  await putOfferPrices(
    client,
    chosen.map((d) => ({ id: d.offerId, price: d.site })),
  )
  console.log(
    `[price:align] KeyCRM прийняв ${chosen.length} цін (202): ${chosen.map((d) => `${d.sku} ${d.site}`).join(', ')}. Перевірка — повторний план (0 розбіжностей) через кілька секунд.`,
  )
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
