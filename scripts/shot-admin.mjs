// Admin screenshots at 1280 for STAGE_ADMIN_SIMPLE (before/after).
// Usage: node scripts/shot-admin.mjs <before|after>  (dev server on :3000, admin from .env)
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')

const tag = process.argv[2] ?? 'before'
const base = process.env.BASE_URL ?? 'http://localhost:3000'
const env = Object.fromEntries(
  readFileSync('.env', 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
)
const out = 'docs/stages/admin-simple/compare'
const shots = [
  ['menu', '/admin'],
  ['product', `/admin/collections/products/${process.env.PRODUCT_ID ?? '1438'}`],
  ['part-type', `/admin/collections/part-types/${process.env.PART_TYPE_ID ?? '1'}`],
  ['settings', '/admin/globals/settings'],
]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const res = await page.request.post(`${base}/api/users/login`, {
  data: { email: env.PAYLOAD_ADMIN_EMAIL, password: env.PAYLOAD_ADMIN_PASSWORD },
})
if (!res.ok()) throw new Error(`login ${res.status()}`)
for (const [name, path] of shots) {
  await page.goto(base + path, { waitUntil: 'networkidle', timeout: 180_000 })
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}/${name}-1280-${tag}.png`, fullPage: true })
  console.log('shot', name)
  if (name === 'menu') {
    // The side menu is collapsed by default — open it for the «nav» shot.
    await page.locator('.nav-toggler').first().click()
    await page.waitForTimeout(2000)
    await page.screenshot({ path: `${out}/nav-1280-${tag}.png`, fullPage: true })
    await page.locator('.nav-toggler').first().click()
    console.log('shot nav')
  }
}
await browser.close()
