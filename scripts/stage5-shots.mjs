/**
 * Stage 5 screenshots → docs/stages/stage5/compare/ (prompt §4). Captures the
 * cart drawer states (empty / min / full) and the checkout + order-accepted
 * pages at 390 / 1280 / 1536 / 1920, uk and ru, from the running prod build; plus
 * the design-export reference pages (DLSCart-Стани, DLSCheckout) served from
 * docs/design-export. The cart is seeded via localStorage with real in-stock
 * SKUs read from the DB. Run against `pnpm start`: node scripts/stage5-shots.mjs
 */
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join, dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'
import pg from 'pg'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXPORT_DIR = join(ROOT, 'docs/design-export')
const OUT = join(ROOT, 'docs/stages/stage5/compare')
const BASE = process.env.BASE_URL || 'http://localhost:3000'
await mkdir(OUT, { recursive: true })

function env(name) {
  if (process.env[name]) return process.env[name]
  for (const l of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = l.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`))
    if (m) return m[1].replace(/^["']|["']$/g, '')
  }
}

// ---- pick real SKUs for the cart (one cheap < 500, a pair summing ≥ 500) ----
const pool = new pg.Pool({ connectionString: env('DATABASE_URL') })
const rows = (
  await pool.query(
    `SELECT sku, price, quantity FROM products WHERE status='in_stock' AND quantity>0 AND price>0 ORDER BY price ASC LIMIT 50`,
  )
).rows.map((r) => ({ sku: r.sku, price: Number(r.price), quantity: Number(r.quantity) }))
await pool.end()
const cheap = rows.find((r) => r.price >= 100 && r.price < 500) || rows[0]
const big = rows.find((r) => r.price >= 500) || rows[rows.length - 1]
const mk = (r, qty = 1) => ({
  sku: r.sku,
  name: r.sku,
  donor: 'Ford Ranger 2006–2012',
  oem: r.sku,
  price: r.price,
  photo: null,
  city: 'Запоріжжя',
  qty,
  maxQty: r.quantity,
  addedAt: Date.now(),
})
const CARTS = {
  empty: [],
  min: [mk(cheap)],
  full: [mk(big), mk(cheap)],
}

// ---- static server for the design export ----
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}
const server = createServer(async (req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0])
    const body = await readFile(join(EXPORT_DIR, url === '/' ? 'index.html' : url))
    res.writeHead(200, {
      'content-type': TYPES[extname(join(EXPORT_DIR, url))] || 'application/octet-stream',
    })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})
await new Promise((r) => server.listen(0, r))
const port = server.address().port
const exp = (name) => `http://127.0.0.1:${port}/${encodeURIComponent(name)}`

const browser = await chromium.launch()
const WIDTHS = [390, 1280, 1536, 1920]
const shot = async (name, w, fn) => {
  const page = await browser.newPage({ viewport: { width: w, height: 1000 }, deviceScaleFactor: 1 })
  try {
    await fn(page)
    await page.screenshot({
      path: join(OUT, `${name}-${w}.png`),
      fullPage: !name.startsWith('cart-') && !name.startsWith('export-cart'),
    })
    console.log('shot', `${name}-${w}`)
  } catch (e) {
    console.log('skip', `${name}-${w}`, String(e).slice(0, 80))
  } finally {
    await page.close()
  }
}

const openCart = async (page, locale, cart) => {
  const prefix = locale === 'uk' ? '' : '/ru'
  await page.goto(`${BASE}${prefix}/catalog`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    (c) => localStorage.setItem('dls_cart', JSON.stringify({ v: 1, items: c, ts: Date.now() })),
    cart,
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(400)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('dls:cart:open')))
  await page.waitForTimeout(700)
}

const gotoCheckout = async (page, locale, cart) => {
  const prefix = locale === 'uk' ? '' : '/ru'
  await page.goto(`${BASE}${prefix}/catalog`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    (c) => localStorage.setItem('dls_cart', JSON.stringify({ v: 1, items: c, ts: Date.now() })),
    cart,
  )
  await page.goto(`${BASE}${prefix}/checkout`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1000)
}

// cart states — key widths + locales
for (const locale of ['uk', 'ru']) {
  const suf = locale === 'uk' ? '' : '-ru'
  for (const w of [390, 1280])
    await shot(`cart-empty${suf}`, w, (p) => openCart(p, locale, CARTS.empty))
  for (const w of [390, 1280])
    await shot(`cart-min${suf}`, w, (p) => openCart(p, locale, CARTS.min))
}
for (const w of WIDTHS) await shot('cart-full', w, (p) => openCart(p, 'uk', CARTS.full))
await shot('cart-full-ru', 1280, (p) => openCart(p, 'ru', CARTS.full))

// checkout — all widths uk + 1280 ru
for (const w of WIDTHS) await shot('checkout', w, (p) => gotoCheckout(p, 'uk', CARTS.full))
await shot('checkout-ru', 1280, (p) => gotoCheckout(p, 'ru', CARTS.full))
// checkout with pickup selected (info note / points)
await shot('checkout-pickup', 1280, async (p) => {
  await gotoCheckout(p, 'uk', CARTS.full)
  await p.getByRole('radio', { name: /Самовивіз/ }).click()
  await p.waitForTimeout(400)
})

// order accepted
for (const locale of ['uk', 'ru']) {
  const suf = locale === 'uk' ? '' : '-ru'
  const prefix = locale === 'uk' ? '' : '/ru'
  await shot(`order${suf}`, 1280, async (p) => {
    await p.goto(`${BASE}${prefix}/order/DLS-100042`, { waitUntil: 'domcontentloaded' })
    await p.waitForTimeout(500)
  })
}

// design-export references
await shot('export-cart-states', 1280, async (p) => {
  await p
    .goto(exp('DLSCart-Стани.dc.html'), { waitUntil: 'networkidle', timeout: 20000 })
    .catch(() => {})
  await p.waitForTimeout(1200)
})
for (const w of [390, 1280]) {
  await shot('export-checkout', w, async (p) => {
    await p
      .goto(exp('DLSCheckout.dc.html'), { waitUntil: 'networkidle', timeout: 20000 })
      .catch(() => {})
    await p.waitForTimeout(1200)
  })
}

await browser.close()
server.close()
console.log('done →', OUT)
