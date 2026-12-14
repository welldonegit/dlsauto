import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import type { Pool } from 'pg'
import { getPayload } from 'payload'

import config from '../src/payload.config'
import {
  createKeycrmClient,
  getOffers,
  keycrmConfig,
  type LinkOffer,
  type OfferWithFlags,
} from '../src/integrations/keycrm'
import { planLinks } from '../src/integrations/keycrm/link-ids'

/**
 * Fill products.keycrmOfferId / keycrmProductId by sku (stage 6 §6, KEYCRM_PLAN
 * §3.5 В2) — run once after the catalog file is imported into KeyCRM.
 *
 *   pnpm keycrm:link-ids            — dry run: read all KeyCRM offers, print the plan
 *   pnpm keycrm:link-ids --write    — also store the ids on our products
 *
 * KeyCRM is only READ (GET /offers?include=product, 50 per page, ≥ 3 s apart —
 * ~1405 offers ≈ 29 requests ≈ 2 min); the client is read-only, any write to
 * KeyCRM throws. Works with KEYCRM_ENABLED=false (needs only KEYCRM_API_KEY).
 * Idempotent: linked products are skipped. A linked product whose exact sku has
 * exactly one non-archived offer with another id (the card was deleted in
 * KeyCRM and imported again, owner 14.12) is «to relink» — rewritten with
 * --write; its stock comes with the next reconcile (≤ 30 min), the initial
 * stock is never written again. Two offers, archived, old sku or case only —
 * a conflict, never overwritten. Writes go straight to SQL (hidden fields).
 */

const WRITE = process.argv.includes('--write')

async function main() {
  const cfg = keycrmConfig()
  if (!cfg.apiKey) throw new Error('KEYCRM_API_KEY is not set')
  const client = createKeycrmClient({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, readOnly: true })

  const offers: LinkOffer[] = []
  for (let page = 1; page < 1000; page += 1) {
    const res = await getOffers(client, { page })
    const data = res?.data ?? []
    offers.push(
      ...data.map((o: OfferWithFlags) => ({
        id: o.id,
        product_id: o.product_id,
        sku: o.sku,
        archived: o.is_archived === true || o.product?.is_archived === true,
      })),
    )
    process.stdout.write(`\rKeyCRM offers read: ${offers.length}/${res?.total ?? '?'}`)
    if (!data.length || page * (res.per_page || 50) >= (res.total ?? 0)) break
  }
  console.log()

  const payload = await getPayload({ config })
  const pool = (payload.db as unknown as { pool: Pool }).pool
  const { rows } = await pool.query<{
    id: number
    sku: string
    keycrm_offer_id: string | null
    previous: string[] | null
  }>(
    `SELECT p.id, p.sku, p.keycrm_offer_id,
            ARRAY(SELECT t.text FROM products_texts t
                   WHERE t.parent_id = p.id AND t.path = 'previousSkus') AS previous
       FROM products p ORDER BY p.id`,
  )
  const plan = planLinks(
    offers,
    rows.map((r) => ({
      id: r.id,
      sku: r.sku,
      previousSkus: r.previous ?? [],
      keycrmOfferId: r.keycrm_offer_id == null ? null : Number(r.keycrm_offer_id),
    })),
  )

  const viaOld = plan.link.filter((l) => l.viaOldSku)
  console.log(`\nsite products: ${rows.length}, KeyCRM offers: ${offers.length}`)
  console.log(
    `to link: ${plan.link.length} (by an old sku: ${viaOld.length}), already linked: ${plan.already}`,
  )
  console.log(`to relink (KeyCRM card replaced): ${plan.relink.length}`)
  console.log(
    `conflicts: ${plan.conflicts.length}, KeyCRM offers without a site product: ${plan.orphanOffers.length}, site products not in KeyCRM: ${plan.missing.length}`,
  )
  const show = (title: string, list: string[]) => {
    if (list.length) console.log(`\n${title} (first 20):\n  ${list.slice(0, 20).join('\n  ')}`)
  }
  show(
    'to relink',
    plan.relink.map((l) => `${l.sku}: offer ${l.fromOfferId} → ${l.offerId}`),
  )
  show('conflicts', plan.conflicts)
  show(
    'linked by an OLD sku — change the sku in KeyCRM',
    viaOld.map((l) => `${l.viaOldSku} → ${l.sku}`),
  )
  show('KeyCRM offers without a site product', plan.orphanOffers)
  show('site products not in KeyCRM', plan.missing)

  if (WRITE && plan.link.length) {
    for (const l of plan.link) {
      await pool.query(
        `UPDATE products SET keycrm_offer_id = $2, keycrm_product_id = $3
          WHERE id = $1 AND keycrm_offer_id IS NULL`,
        [l.productId, l.offerId, l.keycrmProductId],
      )
    }
    console.log(`\nwritten: ${plan.link.length}`)
  }
  if (WRITE && plan.relink.length) {
    let n = 0
    for (const l of plan.relink) {
      const r = await pool.query(
        `UPDATE products SET keycrm_offer_id = $2, keycrm_product_id = $3, updated_at = now()
          WHERE id = $1 AND keycrm_offer_id = $4`,
        [l.productId, l.offerId, l.keycrmProductId, l.fromOfferId],
      )
      n += r.rowCount ?? 0
    }
    console.log(`\nrelinked: ${n} (stock follows with the next reconcile)`)
  }
  if (WRITE && (plan.link.length || plan.relink.length)) {
    await revalidateWebAfterScript('keycrm:link-ids')
  }
  if (!WRITE) console.log('\n(dry run — pass --write to store the ids)')
  process.exit(0)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
