/**
 * Integration probe (ADR 006): for each collection / global whose data is shown
 * on the front, edit it through the Payload REST API on the RUNNING prod server
 * and assert the page that renders it shows the new value WITHOUT a restart — on
 * the very first request (immediate invalidation, not stale-while-revalidate).
 * Each case reverts itself.
 *
 *   BASE_URL=http://localhost:3000 node scripts/check-revalidation.mjs
 *
 * Needs the prod standalone server running (HOSTNAME=::) and a seeded DB. Not in
 * `pnpm test` — CI has no DB/server. The hook wiring itself is unit-tested in
 * src/lib/data/revalidate.test.ts; this proves the end-to-end effect.
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const EMAIL = process.env.PAYLOAD_ADMIN_EMAIL || 'admin@example.com'
const PASSWORD = process.env.PAYLOAD_ADMIN_PASSWORD || 'change-me'

/** In stock and buyable — the REST twin of IN_STOCK_WHERE (src/lib/rules/availability.ts). */
const IN_STOCK = 'where[status][equals]=in_stock&where[quantity][greater_than]=0'

/** Product page path, as the product route builds it (`<slug|id>-<sku>`). */
const productPath = (p) => `/product/${p.slug ?? p.id}-${p.sku}`

/** Author of the review the script creates for itself (and deletes). */
const REVIEW_FIXTURE = 'REVAL-FIXTURE'

async function login() {
  const r = await fetch(`${BASE}/api/users/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })
  const j = await r.json()
  if (!j.token) throw new Error('login failed')
  return j.token
}

const api = (token) => ({
  async get(path) {
    const r = await fetch(`${BASE}${path}`, {
      headers: { authorization: `JWT ${token}` },
    })
    return r.json()
  },
  async write(path, data, method = 'PATCH') {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `JWT ${token}` },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
    return r.json()
  },
})

async function pageHas(path, needle) {
  const html = await (await fetch(`${BASE}${path}`)).text()
  return html.includes(needle)
}

async function run() {
  const token = await login()
  const a = api(token)

  // Resolve ids.
  const catId = (await a.get('/api/categories?where[slug][equals]=shyny-ta-dysky&limit=1')).docs[0]
    ?.id
  const brand = (await a.get('/api/brands?where[slug][equals]=ford&limit=1')).docs[0]
  const model = (await a.get('/api/models?where[slug][equals]=l200-iv-2005&limit=1')).docs[0]
  const pickup = (await a.get('/api/pickup-points?limit=1')).docs[0]
  // Any published in-stock product from the DB (the demo DLS-3C-125 is gone after
  // the Prom import).
  const prod = (await a.get(`/api/products?${IN_STOCK}&sort=-updatedAt&limit=1&depth=0`)).docs?.[0]
  if (!prod) throw new Error('no in-stock product in the DB')
  const PRODUCT = productPath(prod)
  console.log(`product: ${prod.sku} → ${PRODUCT}`)
  // The review case brings its own published review (since 14.12 the DB may hold
  // none) and deletes it afterwards; real reviews are never touched. A fixture
  // left by an interrupted run is removed first.
  for (const r of (await a.get(`/api/reviews?where[author][equals]=${REVIEW_FIXTURE}&limit=50`))
    .docs ?? [])
    await a.write(`/api/reviews/${r.id}`, undefined, 'DELETE')
  let fixture = null
  const home = (await a.get('/api/pages?where[slug][equals]=home&limit=1&depth=0')).docs[0]
  const hotIdx = home?.layout?.findIndex((b) => b.blockType === 'hotOffers')
  const hotTitle = hotIdx >= 0 ? home.layout[hotIdx].items?.[0]?.title : null

  const cases = [
    {
      name: 'settings.headerNote (uk) → /',
      page: '/',
      needle: 'REVAL-HDR-UK',
      apply: () => a.write('/api/globals/settings', { headerNote: 'REVAL-HDR-UK' }, 'POST'),
      revert: () =>
        a.write('/api/globals/settings', { headerNote: 'Відправляємо в день замовлення' }, 'POST'),
    },
    {
      name: 'settings.headerNote (ru) → /ru',
      page: '/ru',
      needle: 'REVAL-HDR-RU',
      apply: () =>
        a.write('/api/globals/settings?locale=ru', { headerNote: 'REVAL-HDR-RU' }, 'POST'),
      revert: () => a.write('/api/globals/settings?locale=ru', { headerNote: '' }, 'POST'),
    },
    {
      name: 'settings.delivery.acceptCashNote → product',
      page: PRODUCT,
      needle: 'REVAL-PAY',
      apply: () =>
        a.write('/api/globals/settings', { delivery: { acceptCashNote: 'REVAL-PAY' } }, 'POST'),
      revert: () =>
        a.write(
          '/api/globals/settings',
          { delivery: { acceptCashNote: 'Готівкою при самовивозі' } },
          'POST',
        ),
    },
    {
      name: 'categories.name → /catalog',
      page: '/catalog',
      needle: 'REVAL-CAT',
      apply: () => a.write(`/api/categories/${catId}`, { name: 'REVAL-CAT' }),
      revert: () => a.write(`/api/categories/${catId}`, { name: 'Шини та диски' }),
    },
    {
      name: 'brands.name → /brand/ford',
      page: '/brand/ford',
      needle: 'REVAL-BRAND',
      apply: () => a.write(`/api/brands/${brand.id}`, { name: 'REVAL-BRAND' }),
      revert: () => a.write(`/api/brands/${brand.id}`, { name: brand.name }),
    },
    {
      name: 'models.name → /brand/mitsubishi/l200-iv-2005',
      page: '/brand/mitsubishi/l200-iv-2005',
      needle: 'REVAL-MODEL',
      apply: () => a.write(`/api/models/${model.id}`, { name: 'REVAL-MODEL' }),
      revert: () => a.write(`/api/models/${model.id}`, { name: model.name }),
    },
    {
      name: 'pickup-points.address → product',
      page: PRODUCT,
      needle: 'REVAL-PICKUP',
      apply: () => a.write(`/api/pickup-points/${pickup.id}`, { address: 'REVAL-PICKUP' }),
      revert: () => a.write(`/api/pickup-points/${pickup.id}`, { address: pickup.address }),
    },
    {
      name: `reviews.text → product (${prod.sku}, test review)`,
      page: PRODUCT,
      needle: 'REVAL-REVIEW',
      // Create a published review on the product and load the page once, so it is
      // cached with the review in it; then the edit must show on the first request.
      apply: async () => {
        fixture = (
          await a.write(
            '/api/reviews',
            {
              author: REVIEW_FIXTURE,
              rating: 5,
              text: 'REVAL-BASE',
              product: prod.id,
              published: true,
            },
            'POST',
          )
        ).doc
        if (!fixture) throw new Error('test review not created')
        if (!(await pageHas(PRODUCT, 'REVAL-BASE')))
          throw new Error('test review not on the product page after create')
        await a.write(`/api/reviews/${fixture.id}`, { text: 'REVAL-REVIEW' })
      },
      revert: async () => {
        if (fixture) await a.write(`/api/reviews/${fixture.id}`, undefined, 'DELETE')
        fixture = null
      },
    },
    {
      name: 'products.price → product',
      page: PRODUCT,
      needle: '98765',
      apply: () => a.write(`/api/products/${prod.id}`, { price: 98765 }),
      revert: () => a.write(`/api/products/${prod.id}`, { price: prod.price }),
    },
  ]

  // pages (hotOffers) — edit the first hot-offer item's title inside the layout.
  if (hotIdx >= 0 && hotTitle != null) {
    const layout = structuredClone(home.layout)
    layout[hotIdx].items[0].title = 'REVAL-HOT'
    cases.push({
      name: 'pages.hotOffers item → /',
      page: '/',
      needle: 'REVAL-HOT',
      apply: () => a.write(`/api/pages/${home.id}`, { layout }),
      revert: () => a.write(`/api/pages/${home.id}`, { layout: home.layout }),
    })
  }

  let pass = 0
  const fails = []
  for (const c of cases) {
    let ok = false
    try {
      await c.apply()
      ok = await pageHas(c.page, c.needle) // first request after the edit
    } catch (e) {
      console.log(`✗ ${c.name} — ${e.message}`)
      fails.push(c.name)
      continue
    } finally {
      await c.revert()
    }
    if (ok) {
      pass++
      console.log(`✓ ${c.name}`)
    } else {
      fails.push(c.name)
      console.log(`✗ ${c.name} — "${c.needle}" not on ${c.page} on the first request`)
    }
  }
  console.log(`\nrevalidation: ${pass}/${cases.length} immediate`)
  console.log(
    'note: part-types / donors / banners use the same withRevalidate wrapper (unit-tested),',
  )
  console.log('      no stable page needle to assert here.')
  if (fails.length) process.exit(1)
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
