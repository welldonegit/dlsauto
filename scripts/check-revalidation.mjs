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

const PRODUCT = '/product/dysky-r16-6x139-7-toyota-hilux-dls-3c-125-DLS-3C-125'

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
      body: JSON.stringify(data),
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
  const prod = (await a.get('/api/products?where[sku][equals]=DLS-3C-125&limit=1')).docs[0]
  const review = (await a.get(`/api/reviews?where[product][equals]=${prod.id}&limit=1`)).docs[0]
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
      name: 'reviews.text → product (DLS-3C-125)',
      page: PRODUCT,
      needle: 'REVAL-REVIEW',
      apply: () => a.write(`/api/reviews/${review.id}`, { text: 'REVAL-REVIEW ' + review.text }),
      revert: () => a.write(`/api/reviews/${review.id}`, { text: review.text }),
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
    await c.apply()
    const ok = await pageHas(c.page, c.needle) // first request after the edit
    await c.revert()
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
