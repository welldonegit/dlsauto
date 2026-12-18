/**
 * KeyCRM stub — ONLY for the local stand (batch 26, ARCH §16, В11). Never in
 * the Dokploy compose files, never with a real key. The site talks to it
 * through the ordinary env: `KEYCRM_API_URL=http://localhost:4010/v1`,
 * `KEYCRM_API_KEY=stub`. In memory, node:http, no dependencies.
 *
 *   pnpm keycrm:stub [--port 4010] [--webhook <site stock webhook URL>]
 *
 * API (the parts the site uses, shapes as in docs/integrations/keycrm/api.yaml):
 *   GET  /v1/offers?filter[sku]=a,b&include=product&sort=id&limit&page  (with price)
 *   GET  /v1/offers/stocks?filter[offers_sku]=a,b&limit&page            (with price)
 *   PUT  /v1/offers         { offers: [{ id | sku, price }] } → 202 (prices, Р92)
 *   PUT  /v1/offers/stocks  { warehouse_id, stocks: [{ sku | id, quantity }] }
 *   POST /v1/products       { name, sku, price, … } → 201 with the product
 *   POST /v1/products/import { products: [...] }    → { status: 'ok' }
 *   POST /v1/order, GET /v1/order?filter[source_uuid]  (source_uuid unique)
 * The sku filter matches without case (the docs do not say how KeyCRM
 * matches) — the site must compare exactly on its side.
 *
 * Control (for checks):
 *   POST /__offers  [{ sku, quantity?, reserve?, archived?, price? }]  add cards
 *   POST /__price   [{ sku, price }]  change «Вартість» (as a manager in KeyCRM)
 *   POST /__stock   { sku, quantity, reserve? }  change the stock → webhook
 *   POST /__faults  { offers?: 'error' | 'short', stocks?: 'error' }  next reads fail
 *   POST /__import-catalog  (body: the site's catalog .xlsx)  like «Імпорт товарів із
 *        файлу» with «Оновлювати існуючі» off: a row whose «Артикул» exists is skipped,
 *        a new one becomes a card with stock 0 / 0 (no stock in a catalog file)
 *   GET  /__state   everything;  POST /__reset
 * A stock change (PUT /offers/stocks, /__stock) sends the stock webhook to
 * `--webhook` like KeyCRM: only when the numbers changed.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { readWorkbook } from '../src/integrations/prom/xlsx'

type OfferRec = {
  id: number
  product_id: number
  sku: string
  quantity: number
  reserve: number
  is_archived: boolean
  name: string
  created_at: string
  price: number
}

const args = process.argv.slice(2)
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const PORT = Number(arg('port') ?? 4010)
const WEBHOOK = arg('webhook') ?? ''

let offers: OfferRec[] = []
let orders: { id: number; source_uuid: string; source_id: number; status_id: number }[] = []
let faults: { offers?: 'error' | 'short'; stocks?: 'error' } = {}
let nextId = 1000
const log: string[] = []

const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19)

function addOffer(sku: string, o: Partial<OfferRec> & { archived?: boolean } = {}): OfferRec {
  const id = nextId++
  const rec: OfferRec = {
    id,
    product_id: id + 50_000,
    sku,
    quantity: o.quantity ?? 0,
    reserve: o.reserve ?? 0,
    is_archived: o.archived === true || o.is_archived === true,
    name: o.name ?? sku,
    created_at: o.created_at ?? now(),
    price: o.price ?? 0,
  }
  offers.push(rec)
  return rec
}

async function sendWebhook(changed: OfferRec[]) {
  if (!WEBHOOK || !changed.length) return
  const body = changed.map((o) => ({
    offer_id: o.id,
    sku: o.sku,
    in_stock: o.quantity,
    in_reserve: o.reserve,
  }))
  try {
    const res = await fetch(WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    log.push(`webhook → ${res.status} ${changed.map((o) => o.sku).join(',')}`)
  } catch (e) {
    log.push(`webhook failed: ${String(e)}`)
  }
}

function setStock(o: OfferRec, quantity: number, reserve?: number): boolean {
  const q = Math.max(0, Math.floor(quantity))
  const r = reserve == null ? o.reserve : Math.max(0, Math.floor(reserve))
  if (q === o.quantity && r === o.reserve) return false
  o.quantity = q
  o.reserve = r
  return true
}

const readRaw = (req: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })

/** «Імпорт товарів із файлу», «Оновлювати існуючі» off: existing sku — skipped. */
function importCatalog(file: Buffer): { created: string[]; skipped: string[] } {
  const out = { created: [] as string[], skipped: [] as string[] }
  const sheet = readWorkbook(file)[0]
  const [head, ...rows] = sheet?.rows ?? []
  const iSku = (head ?? []).indexOf('Артикул')
  const iName = (head ?? []).indexOf('Назва')
  if (iSku < 0) return out
  for (const r of rows) {
    const sku = (r[iSku] ?? '').trim()
    if (!sku) continue
    if (offers.some((o) => o.sku === sku)) out.skipped.push(sku)
    else {
      addOffer(sku, { name: r[iName] ?? sku })
      out.created.push(sku)
    }
  }
  return out
}

const readBody = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      try {
        resolve(text ? JSON.parse(text) : undefined)
      } catch {
        resolve(undefined)
      }
    })
  })

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

function paginate<T>(list: T[], url: URL) {
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 15)))
  const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
  const data = list.slice((page - 1) * limit, page * limit)
  const last = Math.max(1, Math.ceil(list.length / limit))
  return {
    total: list.length,
    current_page: page,
    per_page: limit,
    data,
    next_page_url: page < last ? `${url.pathname}?page=${page + 1}` : null,
  }
}

const skuFilter = (url: URL, key: string) => {
  const raw = url.searchParams.get(`filter[${key}]`)
  if (raw == null) return null
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)
  const path = url.pathname
  const method = req.method ?? 'GET'

  // ------------------------------------------------------------ control
  if (path === '/__import-catalog') {
    const r = importCatalog(await readRaw(req))
    log.push(`import-catalog: +${r.created.length}, skipped ${r.skipped.length}`)
    return send(res, 200, r)
  }
  if (path.startsWith('/__')) {
    const body = await readBody(req)
    if (path === '/__state') return send(res, 200, { offers, orders, faults, log })
    if (path === '/__reset') {
      offers = []
      orders = []
      faults = {}
      log.length = 0
      return send(res, 200, { ok: true })
    }
    if (path === '/__offers' && Array.isArray(body)) {
      const made = (body as Partial<OfferRec & { archived: boolean }>[]).map((o) =>
        addOffer(String(o.sku ?? ''), o),
      )
      return send(res, 200, made)
    }
    if (path === '/__price' && Array.isArray(body)) {
      const done: OfferRec[] = []
      for (const b of body as { sku: string; price: number }[]) {
        const o = offers.find((x) => x.sku === b.sku)
        if (o) {
          o.price = b.price
          done.push(o)
        }
      }
      log.push(`price: ${done.map((o) => `${o.sku}=${o.price}`).join(',')}`)
      return send(res, 200, done)
    }
    if (path === '/__stock' && body && typeof body === 'object') {
      const b = body as { sku: string; quantity: number; reserve?: number }
      const o = offers.find((x) => x.sku === b.sku)
      if (!o) return send(res, 404, { error: 'no such sku' })
      if (setStock(o, b.quantity, b.reserve)) await sendWebhook([o])
      return send(res, 200, o)
    }
    if (path === '/__faults' && body && typeof body === 'object') {
      faults = body as typeof faults
      return send(res, 200, faults)
    }
    return send(res, 404, { error: 'unknown control' })
  }

  // ------------------------------------------------------------ API
  if (!/^Bearer \S+/.test(req.headers.authorization ?? ''))
    return send(res, 401, { message: 'Unauthenticated.' })
  log.push(`${method} ${path}${url.search}`)

  if (method === 'GET' && path === '/v1/offers') {
    if (faults.offers === 'error') return send(res, 500, { message: 'stub fault' })
    const f = skuFilter(url, 'sku')
    const list = offers.filter((o) => !f || f.has(o.sku.toLowerCase()))
    // `sort=id` / `-id` (the price round asks `id`); without it — as created.
    if (url.searchParams.get('sort') === '-id') list.sort((a, b) => b.id - a.id)
    else if (url.searchParams.get('sort') === 'id') list.sort((a, b) => a.id - b.id)
    const page = paginate(
      list.map((o) => ({
        id: o.id,
        product_id: o.product_id,
        sku: o.sku,
        price: o.price,
        quantity: o.quantity,
        in_reserve: o.reserve,
        is_archived: o.is_archived,
        ...(url.searchParams.get('include') === 'product'
          ? {
              product: {
                id: o.product_id,
                name: o.name,
                sku: o.sku,
                is_archived: o.is_archived,
                created_at: o.created_at,
              },
            }
          : {}),
      })),
      url,
    )
    // «Неповна сторінка»: the total says one more than is ever returned.
    if (faults.offers === 'short') page.total += 1
    return send(res, 200, page)
  }

  if (method === 'GET' && path === '/v1/offers/stocks') {
    if (faults.stocks === 'error') return send(res, 500, { message: 'stub fault' })
    const f = skuFilter(url, 'offers_sku')
    const list = offers
      .filter((o) => !f || f.has(o.sku.toLowerCase()))
      .map((o) => ({
        id: o.id,
        sku: o.sku,
        price: o.price,
        quantity: o.quantity,
        reserve: o.reserve,
      }))
    return send(res, 200, paginate(list, url))
  }

  if (method === 'PUT' && path === '/v1/offers') {
    const b = (await readBody(req)) as { offers?: { id?: number; sku?: string; price?: number }[] }
    for (const x of b?.offers ?? []) {
      const o = offers.find((y) => (x.id != null ? y.id === x.id : y.sku === x.sku))
      if (o && typeof x.price === 'number') o.price = x.price
    }
    log.push(`PUT offers: ${(b?.offers ?? []).length}`)
    return send(res, 202, { status: true })
  }

  if (method === 'PUT' && path === '/v1/offers/stocks') {
    const b = (await readBody(req)) as {
      stocks?: { sku?: string; id?: number; quantity: number }[]
    }
    const changed: OfferRec[] = []
    for (const s of b?.stocks ?? []) {
      const o = offers.find((x) => (s.id != null ? x.id === s.id : x.sku === s.sku))
      if (o && setStock(o, s.quantity)) changed.push(o)
    }
    await sendWebhook(changed)
    return send(res, 202, { status: 'ok' })
  }

  if (method === 'POST' && path === '/v1/products') {
    const b = (await readBody(req)) as { name?: string; sku?: string } | undefined
    if (!b?.name) return send(res, 422, { message: 'The name field is required.' })
    const o = addOffer(String(b.sku ?? ''), { name: b.name })
    return send(res, 201, { id: o.product_id, name: o.name, sku: o.sku, created_at: o.created_at })
  }

  if (method === 'POST' && path === '/v1/products/import') {
    const b = (await readBody(req)) as { products?: { name: string; sku: string }[] }
    for (const p of b?.products ?? [])
      if (!offers.some((o) => o.sku === p.sku)) addOffer(p.sku, { name: p.name })
    return send(res, 200, { status: 'ok' })
  }

  if (method === 'POST' && path === '/v1/order') {
    const b = (await readBody(req)) as { source_uuid?: string; source_id?: number }
    if (orders.some((o) => o.source_uuid === b?.source_uuid))
      return send(res, 422, { message: 'The source uuid has already been taken.' })
    const o = {
      id: nextId++,
      source_uuid: String(b?.source_uuid ?? ''),
      source_id: Number(b?.source_id ?? 0),
      status_id: 1,
    }
    orders.push(o)
    return send(res, 201, o)
  }

  if (method === 'GET' && path === '/v1/order') {
    const su = url.searchParams.get('filter[source_uuid]')
    return send(
      res,
      200,
      paginate(
        orders.filter((o) => !su || o.source_uuid === su),
        url,
      ),
    )
  }

  return send(res, 404, { message: 'Not found (stub).' })
})

server.listen(PORT, () => {
  console.log(`KeyCRM stub on http://localhost:${PORT}/v1 — webhook → ${WEBHOOK || '(none)'}`)
})
