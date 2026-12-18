/**
 * Prom API stub — ONLY for the local stand (STAGE_PRICE_SYNC_1). Never in the
 * Dokploy compose files, never with a real token. The site talks to it through
 * the ordinary env: `PROM_API_URL=http://localhost:4020/api/v1`,
 * `PROM_API_TOKEN=stub`. In memory, node:http, no dependencies.
 *
 *   pnpm prom:stub [--port 4020]
 *
 * API (the part the site uses; shapes — docs/integrations/prom/public-api/):
 *   POST /api/v1/products/edit  [{ id, price, … }] → { processed_ids, errors, warnings }
 *        (unknown id → errors[id]); every body is kept for the check
 *   GET  /api/v1/products/{id}  → { product: { id, external_id, price, presence,
 *        quantity_in_stock, status, currency } }
 * Control:
 *   POST /__products [{ id, external_id?, price?, presence?, quantity_in_stock? }]  add
 *   POST /__faults   { edit?: 'error' | 'reject' }  next edits: 500 / errors for every id
 *   GET  /__state    products + every edit body;  POST /__reset
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

type Listing = {
  id: number
  external_id: string
  price: number
  presence: string
  quantity_in_stock: number
  status: string
  currency: string
}

const args = process.argv.slice(2)
const portArg = args.indexOf('--port')
const PORT = Number(portArg >= 0 ? args[portArg + 1] : 4020)

let products = new Map<number, Listing>()
let edits: unknown[] = []
let faults: { edit?: 'error' | 'reject' } = {}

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

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)
  const path = url.pathname
  const method = req.method ?? 'GET'

  if (path.startsWith('/__')) {
    const body = await readBody(req)
    if (path === '/__state')
      return send(res, 200, { products: [...products.values()], edits, faults })
    if (path === '/__reset') {
      products = new Map()
      edits = []
      faults = {}
      return send(res, 200, { ok: true })
    }
    if (path === '/__products' && Array.isArray(body)) {
      for (const p of body as Partial<Listing>[]) {
        const id = Number(p.id)
        products.set(id, {
          id,
          external_id: p.external_id ?? '',
          price: p.price ?? 0,
          presence: p.presence ?? 'available',
          quantity_in_stock: p.quantity_in_stock ?? 1,
          status: p.status ?? 'on_display',
          currency: p.currency ?? 'UAH',
        })
      }
      return send(res, 200, { count: products.size })
    }
    if (path === '/__faults' && body && typeof body === 'object') {
      faults = body as typeof faults
      return send(res, 200, faults)
    }
    return send(res, 404, { error: 'unknown control' })
  }

  if (!/^Bearer \S+/.test(req.headers.authorization ?? ''))
    return send(res, 401, { error: 'Unauthorized' })

  if (method === 'POST' && path === '/api/v1/products/edit') {
    const body = await readBody(req)
    edits.push(body)
    if (faults.edit === 'error') return send(res, 500, { error: 'stub fault' })
    const processed: number[] = []
    const errors: Record<string, string> = {}
    for (const item of Array.isArray(body) ? (body as Record<string, unknown>[]) : []) {
      const id = Number(item.id)
      const p = products.get(id)
      if (!p || faults.edit === 'reject') {
        errors[String(id)] = p ? 'stub reject' : 'Product not found'
        continue
      }
      if (typeof item.price === 'number') p.price = item.price
      processed.push(id)
    }
    return send(res, 200, { processed_ids: processed, errors, warnings: {} })
  }

  const m = /^\/api\/v1\/products\/(\d+)$/.exec(path)
  if (method === 'GET' && m) {
    const p = products.get(Number(m[1]))
    return p ? send(res, 200, { product: p }) : send(res, 404, { error: 'Product not found' })
  }

  return send(res, 404, { error: 'Not found (stub).' })
})

server.listen(PORT, () => {
  console.log(`Prom stub on http://localhost:${PORT}/api/v1`)
})
