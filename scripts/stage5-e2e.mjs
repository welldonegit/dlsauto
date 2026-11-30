// Stage 5 e2e on the prod build: add → cart → checkout → order accepted for each
// delivery method, plus the buy-just-sold path. Reserves real products, then
// restores their stock and deletes the created orders in a finally block so the
// owner's dev DB is left exactly as it was. Run: node .stage5-e2e.mjs
import { readFileSync } from 'node:fs'

import { chromium } from '@playwright/test'
import pg from 'pg'

function env(name) {
  if (process.env[name]) return process.env[name]
  for (const l of readFileSync('.env', 'utf8').split('\n')) {
    const m = l.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`))
    if (m) return m[1].replace(/^["']|["']$/g, '')
  }
  return undefined
}

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const pool = new pg.Pool({ connectionString: env('DATABASE_URL') })

const results = []
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond, extra })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`)
}

const db = await pool.connect()
const snapshots = []
let maxOrderId = 0
let browser

try {
  maxOrderId = Number((await db.query('SELECT COALESCE(MAX(id),0) AS m FROM orders')).rows[0].m)
  const picked = (
    await db.query(`
      SELECT p.id, p.sku, p.slug, p.price, p.quantity, p.in_reserve, p.status
      FROM products p
      WHERE p.status='in_stock' AND p.quantity>0 AND p.price>0
      ORDER BY p.price DESC LIMIT 12`)
  ).rows
  if (picked.length < 7) throw new Error('not enough in-stock products for e2e')
  for (const p of picked)
    snapshots.push({ id: p.id, quantity: p.quantity, in_reserve: p.in_reserve, status: p.status })

  const item = (p) => ({
    sku: p.sku,
    name: p.sku,
    donor: '',
    oem: p.sku,
    price: Number(p.price),
    photo: null,
    city: '',
    qty: 1,
    maxQty: Number(p.quantity),
    addedAt: Date.now(),
  })
  const seed = async (page, prods) =>
    page.evaluate((payload) => localStorage.setItem('dls_cart', JSON.stringify(payload)), {
      v: 1,
      items: prods.map((x) => x),
      ts: Date.now(),
    })

  browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  const page = await ctx.newPage()

  const fillContacts = async (p, email = '') => {
    await p.fill('#co-name', 'Тест Тестенко')
    await p.fill('#co-phone', '0671234567')
    if (email) await p.fill('#co-email', email)
  }
  const agreeAndSubmit = async (p) => {
    await p.locator('.dls-co__confirm--aside').waitFor({ state: 'visible', timeout: 10000 })
    await p.locator('.dls-co__confirm--aside input[type=checkbox]').check({ force: true })
    await p.getByRole('button', { name: 'Підтвердити замовлення' }).first().click()
  }

  // ---- Flow 1: UI add (В кошик) + pickup ----
  {
    const prod = picked[0]
    await page.goto(`${BASE}/product/${prod.slug}-${prod.sku}`, { waitUntil: 'domcontentloaded' })
    await page
      .getByRole('button', { name: /В кошик/ })
      .first()
      .click()
    const badge = await page.getByRole('button', { name: /Кошик \(1\)/ }).count()
    ok('add-to-cart updates header badge', badge > 0)
    await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(800)
    await fillContacts(page, 'buyer@example.com')
    await page.getByRole('radio', { name: /Самовивіз/ }).click()
    await agreeAndSubmit(page)
    await page.waitForURL(/\/order\/DLS-/, { timeout: 15000 }).catch(() => {})
    const onOrder = /\/order\/DLS-/.test(page.url())
    ok('pickup: reaches order-accepted page', onOrder, page.url())
    const numShown = await page.getByText(/DLS-\d+/).count()
    ok('pickup: order number shown', numShown > 0)
    const after = (await db.query('SELECT quantity FROM products WHERE id=$1', [prod.id])).rows[0]
    ok(
      'pickup: stock decremented',
      Number(after.quantity) === Number(prod.quantity) - 1,
      `${prod.quantity} → ${after.quantity}`,
    )
  }

  // ---- Flow 2: Nova Poshta (plain text, no key) ----
  {
    await page.goto(`${BASE}/catalog`, { waitUntil: 'domcontentloaded' })
    await seed(page, [item(picked[1]), item(picked[2])])
    await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(800)
    await fillContacts(page)
    // NP is the default; fill city + branch as plain text (no carrier key)
    await page.fill('#co-city', 'Київ')
    await page.fill('#co-branch', 'Відділення №1, вул. Хрещатик, 1')
    await agreeAndSubmit(page)
    await page.waitForURL(/\/order\/DLS-/, { timeout: 15000 }).catch(() => {})
    ok('nova-poshta: reaches order-accepted page', /\/order\/DLS-/.test(page.url()), page.url())
  }

  // ---- Flow 3: Delivery ----
  {
    await page.goto(`${BASE}/catalog`, { waitUntil: 'domcontentloaded' })
    await seed(page, [item(picked[3]), item(picked[4])])
    await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(800)
    await fillContacts(page)
    await page.getByRole('radio', { name: /^Delivery$/ }).click()
    await page.waitForTimeout(300)
    await page.fill('#co-city', 'Львів')
    await page.fill('#co-branch', 'Відділення №3')
    await agreeAndSubmit(page)
    await page.waitForURL(/\/order\/DLS-/, { timeout: 15000 }).catch(() => {})
    ok('delivery: reaches order-accepted page', /\/order\/DLS-/.test(page.url()), page.url())
  }

  // ---- Flow 4: buy a part that just sold ----
  {
    const prod = picked[5]
    await page.goto(`${BASE}/catalog`, { waitUntil: 'domcontentloaded' })
    await seed(page, [item(prod)])
    await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(800)
    await fillContacts(page)
    await page.getByRole('radio', { name: /Самовивіз/ }).click()
    // It sells out after the page loaded, before submit:
    await db.query('UPDATE products SET quantity=0, in_reserve=1 WHERE id=$1', [prod.id])
    await agreeAndSubmit(page)
    await page.waitForTimeout(1500)
    const stillCheckout = /\/checkout/.test(page.url())
    const errShown = await page.getByText(/щойно забрали/).count()
    ok('sold: order blocked, stays on checkout', stillCheckout, page.url())
    ok('sold: «щойно забрали» shown', errShown > 0)
  }

  // ---- idempotency: an order was created with a key ----
  {
    const r = await db.query(
      'SELECT COUNT(*) AS c FROM orders WHERE id>$1 AND idempotency_key IS NOT NULL',
      [maxOrderId],
    )
    ok('orders carry an idempotency key', Number(r.rows[0].c) >= 1, `${r.rows[0].c} keyed`)
  }

  // ---- order cancellation: place → unavailable → cancel (admin) → buyable ----
  {
    const prod = picked[6]
    await page.goto(`${BASE}/catalog`, { waitUntil: 'domcontentloaded' })
    await seed(page, [item(prod)])
    await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(800)
    await fillContacts(page)
    await page.getByRole('radio', { name: /Самовивіз/ }).click()
    await agreeAndSubmit(page)
    await page.waitForURL(/\/order\/DLS-/, { timeout: 15000 }).catch(() => {})
    const placed = /\/order\/DLS-/.test(page.url())
    const row = (await db.query('SELECT id, quantity FROM products WHERE id=$1', [prod.id])).rows[0]
    ok('cancel: part reserved after order (unavailable)', placed && Number(row.quantity) === 0)
    // the just-created order id
    const orderId = (await db.query('SELECT MAX(id) AS id FROM orders WHERE id>$1', [maxOrderId]))
      .rows[0].id
    // admin login → cancel endpoint
    const login = await fetch(`${BASE}/api/users/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: env('PAYLOAD_ADMIN_EMAIL'),
        password: env('PAYLOAD_ADMIN_PASSWORD'),
      }),
    })
    const { token } = await login.json()
    const res = await fetch(`${BASE}/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `JWT ${token}` },
    })
    ok('cancel: endpoint 200 for admin', res.ok, String(res.status))
    const after = (await db.query('SELECT quantity FROM products WHERE id=$1', [prod.id])).rows[0]
    const o = (await db.query('SELECT status FROM orders WHERE id=$1', [orderId])).rows[0]
    ok('cancel: status «скасовано»', o?.status === 'скасовано', o?.status)
    ok(
      'cancel: part returned to sale (buyable)',
      Number(after.quantity) > 0,
      `qty ${after.quantity}`,
    )
    // cancelling again is a no-op
    const res2 = await fetch(`${BASE}/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `JWT ${token}` },
    })
    const body2 = await res2.json().catch(() => ({}))
    ok(
      'cancel: second cancel is a no-op',
      res2.ok && body2.result === 'already',
      JSON.stringify(body2),
    )
  }

  await browser.close()
} finally {
  // restore stock + delete the e2e orders — leave the dev DB untouched
  for (const s of snapshots) {
    await db.query('UPDATE products SET quantity=$2, in_reserve=$3, status=$4 WHERE id=$1', [
      s.id,
      s.quantity,
      s.in_reserve,
      s.status,
    ])
  }
  const created = (await db.query('SELECT id FROM orders WHERE id>$1', [maxOrderId])).rows.map(
    (r) => r.id,
  )
  if (created.length) {
    await db.query('DELETE FROM orders WHERE id>$1', [maxOrderId])
  }
  console.log(`cleanup: restored ${snapshots.length} products, deleted ${created.length} orders`)
  db.release()
  await pool.end()
  if (browser) await browser.close().catch(() => {})
}

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
