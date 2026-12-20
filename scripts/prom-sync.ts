import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { existsSync, readFileSync } from 'fs'
import path from 'path'

import { getPayload } from 'payload'

import { MODELS } from './seed/catalog-reference'

import config from '../src/payload.config'
import { hidesUntilReview } from '../src/lib/rules'
import { isPriceFromKeycrm } from '../src/lib/prices/config'
import type { PositionRule } from '../src/lib/rules/position'
import {
  buildTypeDictionary,
  detectPosition,
  detectType,
} from '../src/lib/product-import/part-type'
import { pool } from '../src/lib/product-import/service'
import { createPromProduct, loadImportRefs, photoDownloader } from '../src/integrations/prom/create'
import { oemCandidates } from '../src/integrations/prom/parse'
import { buildRecords, exportRowsById, type TypeFallback } from '../src/integrations/prom/records'
import {
  guardReasons,
  matchNewListings,
  planExisting,
  planMissing,
  promPictureId,
  type KeepNote,
  type Lifecycle,
  type ListingMatch,
  type MatchCandidate,
  type ProductChange,
  type SiteProduct,
  type SiteStatus,
} from '../src/integrations/prom/sync'
import { readWorkbook } from '../src/integrations/prom/xlsx'

/**
 * `pnpm prom:sync --file=<export.xlsx> [--write] [--force]`
 * (docs/stages/STAGE_PROM_SYNC_1712_PROMPT.md). Brings the catalog in line with
 * a fresh Prom export, by promId; rules — `src/integrations/prom/sync.ts`:
 *  - existing product: price (with PRICE_FROM_KEYCRM=true — not taken, a
 *    difference is a line of the plan, Р92); status and quantity by the import rules (Р57/Р58);
 *    hidden stays hidden; KeyCRM-linked or reserved by a site order — price only;
 *  - on the site, gone from the export → «Продано»;
 *  - new in the export → matched with products without promId by Prom picture
 *    ids (a unique open one gets the promId; a draft or an unclear match is only
 *    shown), the rest created like `import:prom` (type from the markup, else from
 *    the name; article — next free of the model prefix; doubtful → hidden);
 * Default is the plan; `--write` writes, refusing past the guards without
 * `--force`; a repeat run changes nothing. Drops the web cache after writing.
 * Run it in the worker container (file delivery — DEPLOY.md §9.3).
 */

const MARKUP_DEFAULT = 'docs/products/DLSAuto_prom_rozmitka.xlsx'

const NOTE_LABEL: Record<KeepNote, string> = {
  keycrm: "зв'язані з KeyCRM — кількість і статус не чіпаємо",
  reserve: 'бронь замовлення сайту — кількість і статус не чіпаємо',
  hidden: 'приховані — лишаються прихованими',
  price_from: 'ціна «від» на Prom — ціну не беремо',
  currency: 'валюта не UAH — ціну не беремо',
  price_zero: 'ціна на Prom порожня / 0 — ціну не беремо',
  on_order: 'наявність «під замовлення» (цифра) — в наявності',
}

function arg(name: string): string | undefined {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`))
  return a ? a.slice(name.length + 3) : undefined
}

function describe(c: ProductChange): string {
  const parts: string[] = []
  if (c.price) parts.push(`ціна ${c.price.from} → ${c.price.to}`)
  if (c.status) parts.push(`статус ${c.status.from} → ${c.status.to}`)
  if (c.quantity) parts.push(`к-сть ${c.quantity.from} → ${c.quantity.to}`)
  return `${c.sku.padEnd(12)} promId ${c.promId.padEnd(11)} ${parts.join(', ')}`
}

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const force = process.argv.includes('--force')
  const file = arg('file')
  if (!file) throw new Error('Вкажіть файл вигрузки: --file=<шлях до .xlsx>')
  const markupPath = arg('markup') ?? MARKUP_DEFAULT

  const exportRows = readWorkbook(readFileSync(path.resolve(file)))[0].rows
  const markupRows = existsSync(path.resolve(markupPath))
    ? readWorkbook(readFileSync(path.resolve(markupPath)))[0].rows
    : []
  const exports = exportRowsById(exportRows)
  // Р92: with prices from KeyCRM the site's price is KeyCRM's — Prom's is shown only.
  const priceFromKeycrm = isPriceFromKeycrm()
  const drifts: { sku: string; promId: string; prom: number; site: number }[] = []

  const payload = await getPayload({ config })
  const log = (m: string) => console.log(`[prom:sync] ${m}`)

  // ---- site products with a promId
  const all = await payload.find({
    collection: 'products',
    limit: 100000,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: {
      sku: true,
      promId: true,
      status: true,
      quantity: true,
      inReserve: true,
      price: true,
      keycrmOfferId: true,
    },
  })
  const toSite = (d: (typeof all.docs)[number]): SiteProduct => ({
    id: d.id as number,
    sku: String(d.sku ?? ''),
    promId: String(d.promId ?? ''),
    status: (d.status as SiteStatus) ?? 'in_stock',
    quantity: Number(d.quantity ?? 0),
    inReserve: Number(d.inReserve ?? 0),
    price: Number(d.price ?? 0),
    keycrmOfferId: (d.keycrmOfferId as number | null | undefined) ?? null,
  })
  const site = all.docs.filter((d) => String(d.promId ?? '').trim()).map(toSite)
  const siteByPromId = new Map(site.map((s) => [s.promId.trim(), s]))

  // ---- steps 2–4
  const changes: ProductChange[] = []
  const notes = new Map<KeepNote, number>()
  const note = (n: KeepNote[]) => n.forEach((x) => notes.set(x, (notes.get(x) ?? 0) + 1))
  let compared = 0
  let unchanged = 0
  const gone: SiteProduct[] = []
  for (const s of site) {
    const ex = exports.get(s.promId.trim())
    const plan = ex ? planExisting(s, ex, { priceFromKeycrm }) : planMissing(s)
    if (plan.priceDrift) drifts.push({ sku: s.sku, promId: s.promId, ...plan.priceDrift })
    if (ex) compared += 1
    else gone.push(s)
    note(plan.notes)
    if (plan.change) changes.push(plan.change)
    else unchanged += 1
  }

  // ---- step 6: new listings against products without promId
  const newIds = [...exports.keys()].filter((id) => !siteByPromId.has(id))
  const candRows = await pool(payload).query<{
    id: number
    sku: string
    name: string | null
    lifecycle: Lifecycle
  }>(
    `SELECT p.id, p.sku, l.name, p.lifecycle FROM products p
       LEFT JOIN products_locales l ON l._parent_id = p.id AND l._locale = 'uk'
     WHERE coalesce(trim(p.prom_id), '') = ''`,
  )
  const pics = await pool(payload).query<{ product_id: number; entry_name: string }>(
    `SELECT product_id, entry_name FROM import_photos WHERE product_id IS NOT NULL`,
  )
  const codes = await pool(payload).query<{ _parent_id: number; number: string }>(
    `SELECT _parent_id, number FROM products_oem`,
  )
  const candidates: MatchCandidate[] = candRows.rows.map((c) => ({
    id: c.id,
    sku: c.sku,
    name: c.name ?? '',
    lifecycle: c.lifecycle,
    pictureIds: pics.rows
      .filter((p) => p.product_id === c.id)
      .map((p) => promPictureId(p.entry_name))
      .filter((x): x is string => Boolean(x)),
    codes: codes.rows.filter((o) => o._parent_id === c.id).map((o) => o.number),
  }))
  const matches = matchNewListings(
    newIds.map((id) => {
      const ex = exports.get(id)!
      return {
        promId: id,
        name: ex.nameUk,
        pictureIds: ex.images.map(promPictureId).filter((x): x is string => Boolean(x)),
        codes: [ex.kod, ...oemCandidates(ex)].filter(Boolean),
      }
    }),
    candidates,
  )

  // Linked products: the promId plus the existing-product rules in the same run.
  const links: { productId: number; promId: string; change: ProductChange | null }[] = []
  for (const [promId, m] of matches) {
    if (m.kind !== 'link') continue
    const d = all.docs.find((x) => x.id === m.productId)!
    const plan = planExisting({ ...toSite(d), promId }, exports.get(promId)!, { priceFromKeycrm })
    if (plan.priceDrift) drifts.push({ sku: String(d.sku ?? ''), promId, ...plan.priceDrift })
    note(plan.notes)
    links.push({ productId: m.productId, promId, change: plan.change })
  }

  // ---- step 5: records for the listings to create (same code as import:prom)
  const types = await payload.find({
    collection: 'part-types',
    locale: 'uk', // the markup and listing names are uk (STAGE_RU_3)
    limit: 1000,
    depth: 0,
    pagination: false,
  })
  const dict = buildTypeDictionary(
    types.docs.map((t) => ({
      id: t.id as number,
      name: t.name as string,
      positionRule: t.positionRule as PositionRule,
      aliases: (t.aliases ?? []).map((a) => a.value).filter(Boolean),
    })),
  )
  const toCreate = new Set(
    [...matches].filter(([, m]) => m.kind === 'create').map(([promId]) => promId),
  )
  // The markup knows the 20.11 listings only; a new one gets its type and side
  // from the name, as the admin import does (§7) — no side the type needs → review.
  const fallback: TypeFallback = (ex) => {
    if (!toCreate.has(ex.promId)) return null
    const t = detectType(ex.nameUk || ex.nameRu, dict)
    if (!t) return null
    const position = detectPosition(ex.nameUk || ex.nameRu, t.positionRule)
    return { type: t.name, position: position === 'none' ? null : position, review: !position }
  }
  const built = buildRecords(exportRows, markupRows, MODELS, fallback)
  const records = built.records.filter((r) => toCreate.has(r.promId))
  const notTyped = built.skipped.filter((s) => toCreate.has(s.promId))

  // ---- plan
  const priceChanges =
    changes.filter((c) => c.price).length + links.filter((l) => l.change?.price).length
  const count = (k: 'price' | 'status' | 'quantity') => changes.filter((c) => c[k]).length
  const out: string[] = []
  out.push(`\n==================== prom:sync — ${write ? 'ЗАПИС' : 'ПЛАН'} ====================`)
  out.push(`файл: ${file} — оголошень ${exports.size}; на сайті з promId: ${site.length}`)
  out.push(`порівняно за promId: ${compared}; без змін: ${unchanged}`)
  out.push(
    `зміни: ${changes.length} — ціна ${count('price')}, статус ${count('status')}, кількість ${count('quantity')}`,
  )
  out.push(
    `  → продано: ${changes.filter((c) => c.status?.to === 'sold').length} (з них зникли з вигрузки: ${changes.filter((c) => c.status?.to === 'sold' && gone.some((g) => g.id === c.id)).length})`,
  )
  out.push(`  → знову в наявності: ${changes.filter((c) => c.status?.to === 'in_stock').length}`)
  out.push(`зникли з вигрузки: ${gone.length}`)
  out.push(`нові в вигрузці: ${newIds.length}`)
  out.push(`  → записати promId товару сайту: ${links.length}`)
  out.push(
    `  → чернетки (не створюємо, не змінюємо): ${[...matches.values()].filter((m) => m.kind === 'draft').length}`,
  )
  out.push(
    `  → неоднозначно (не створюємо, вирішити вручну): ${[...matches.values()].filter((m) => m.kind === 'unclear').length}`,
  )
  out.push(
    `  → створити: ${records.length} (з них «на перевірці», приховані: ${records.filter((r) => hidesUntilReview(r.reasons)).length}); тип не розпізнано — пропущено: ${notTyped.length}`,
  )
  if (notes.size) {
    out.push('\nне змінено за правилом (Prom відрізняється або товар прихований):')
    for (const [k, n] of notes) out.push(`  ${String(n).padStart(4)}  ${NOTE_LABEL[k]}`)
  }
  if (priceFromKeycrm) {
    out.push(
      `\nціну веде KeyCRM (PRICE_FROM_KEYCRM) — ціну з Prom не беремо; розбіжностей: ${drifts.length}`,
    )
    for (const d of drifts)
      out.push(
        `  ${d.sku.padEnd(12)} promId ${d.promId.padEnd(11)} на Prom ${d.prom}, на сайті ${d.site}`,
      )
  }
  if (changes.length) {
    out.push('\nзміни товарів:')
    for (const c of changes) out.push(`  ${describe(c)}`)
  }
  if (newIds.length) {
    out.push('\nнові оголошення:')
    const label = (m: ListingMatch) => {
      if (m.kind === 'create') return 'створити'
      if (m.kind === 'link')
        return `promId → ${m.sku} (${m.by === 'photo' ? `спільних фото ${m.shared}` : 'за кодом, фото на сайті немає'})`
      const who = m.products.map((p) => `${p.sku} (${p.by === 'photo' ? 'фото' : 'код'})`)
      return `${m.kind === 'draft' ? 'чернетка' : 'неоднозначно'}: ${who.join(', ')}`
    }
    for (const id of newIds) {
      const ex = exports.get(id)!
      const m = matches.get(id)!
      const r = records.find((x) => x.promId === id)
      const extra = r
        ? ` | тип ${r.partTypeName}, модель ${r.modelSlug ?? '—'}${r.reasons.length ? `, перевірка: ${r.reasons.join('/')}` : ''}`
        : ''
      const what = notTyped.some((s) => s.promId === id)
        ? 'пропустити: тип не розпізнано (як в import:prom)'
        : label(m)
      out.push(`  ${id.padEnd(11)} ${ex.nameUk.slice(0, 60).padEnd(60)} → ${what}${extra}`)
      const l = links.find((x) => x.promId === id)
      if (l?.change) out.push(`  ${''.padEnd(11)} і ${describe(l.change)}`)
    }
  }
  const guards = guardReasons({
    newListings: newIds.length,
    gone: gone.length,
    priceChanges,
    compared: compared + links.length,
  })
  if (guards.length) out.push(`\nЗАПОБІЖНИКИ: ${guards.join('; ')}`)
  const total = changes.length + links.length + records.length
  out.push(`\nусього дій: ${total}`)
  out.push('==========================================================\n')
  console.log(out.join('\n'))

  if (!write) {
    log('план: нічого не записано. Запис — з --write.')
    return
  }
  if (guards.length && !force) {
    log(`--write відмовлено: ${guards.join('; ')}. Перевірте вигрузку; свідомо — з --force.`)
    process.exitCode = 2
    return
  }
  if (!total) {
    log('змін немає.')
    return
  }

  const write1 = (id: number, c: ProductChange | null, promId?: string) => {
    const data: Record<string, unknown> = {}
    if (promId) data.promId = promId
    if (c?.price) data.price = c.price.to
    if (c?.status) data.status = c.status.to
    if (c?.quantity) data.quantity = c.quantity.to
    return payload.update({
      collection: 'products',
      id,
      data,
      locale: 'uk',
      depth: 0,
      overrideAccess: true,
    })
  }
  for (const c of changes) await write1(c.id, c)
  log(`оновлено товарів: ${changes.length}`)
  for (const l of links) await write1(l.productId, l.change, l.promId)
  log(`promId записано: ${links.length}`)

  const refs = await loadImportRefs(payload)
  const downloadPhotos = photoDownloader(payload, log)
  let created = 0
  for (const r of records) {
    const partType = refs.ptId.get(r.partTypeName)
    if (!partType) {
      log(`WARN тип «${r.partTypeName}» немає в базі — ${r.promId} пропущено`)
      continue
    }
    const photos = await downloadPhotos(r)
    const doc = await createPromProduct(payload, r, partType, refs, photos, { sku: 'auto' })
    created += 1
    log(
      `створено ${doc.sku} (${doc.status}) ← promId ${r.promId}, фото ${photos.length}/${r.images.length}`,
    )
  }
  log(`створено: ${created}`)
  await revalidateWebAfterScript('prom:sync')
}

run()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
