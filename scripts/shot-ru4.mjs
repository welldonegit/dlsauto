/**
 * STAGE_RU_4 — uk screenshots «до / після» (owner 21.12). Runs in the Playwright
 * image against the local `pnpm dev` (`--network host`):
 *
 *   docker run --rm --network host -v /workspaces/dlsauto:/workspaces/dlsauto \
 *     -w /workspaces/dlsauto mcr.microsoft.com/playwright:v1.64.1-noble \
 *     node scripts/shot-ru4.mjs <outDir> [nameFilter] [--locale=ru]
 *
 * 390 and 1280, full page (interactive states — the viewport). Animations off,
 * reduced motion, <video> hidden on both sides (autoplay frames are noise), the
 * Next dev indicator removed. Compare with
 * `node scripts/compare-ru4.mjs <a> <b>`.
 */
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const args = process.argv.slice(2)
const out = args.find((a) => !a.startsWith('--')) || 'docs/stages/ru4/before'
const filter = args.filter((a) => !a.startsWith('--'))[1] || ''
const ru = args.includes('--locale=ru')
const P = ru ? '/ru' : ''
const widths = (args.find((a) => a.startsWith('--widths=')) || '--widths=390,1280')
  .slice(9)
  .split(',')
  .map(Number)

const IN_STOCK = '/product/turbina-ford-ranger-2-5-ditc-16v-mazda-bt-50-2006-2012-4943873-FR06-0003'
const SOLD = '/product/palyvna-reika-rampa-nissan-navara-d22-17520eb305-ND22-0011'

/** name, path, optional action; `only` — one width. */
const PAGES = [
  { name: 'home', path: '/' },
  { name: 'catalog', path: '/catalog' },
  { name: 'category', path: '/catalog/kuzovni-detali' },
  { name: 'brand', path: '/brand/ford' },
  { name: 'model', path: '/brand/ford/ranger-1998' },
  { name: 'type-model', path: '/brand/ford/ranger-1998/krylo' },
  { name: 'product', path: IN_STOCK },
  { name: 'product-sold', path: SOLD },
  { name: 'order-accepted', path: '/order/DLS-100012' },
  { name: 'search', path: '/search?q=' + encodeURIComponent('фара') },
  { name: 'search-empty', path: '/search?q=qqqzzzxxx' },
  {
    name: 'favorites',
    path: '/favorites',
    wishlist: ['FR06-0003', 'FR06-0005', 'ND22-0011'],
    // the list is fetched on the client: wait for its three cards with photos
    ready: () => {
      const imgs = [...document.querySelectorAll('main img')]
      return imgs.length >= 3 && imgs.every((i) => i.complete && i.naturalWidth > 0)
    },
  },
  { name: 'contacts', path: '/contacts' },
  { name: 'about', path: '/about' },
  { name: 'vacancies', path: '/vacancies' },
  { name: 'vacancy', path: '/vacancies/menedzher-z-prodazhu' },
  { name: 'oferta', path: '/oferta' },
  { name: '404', path: '/tsiiei-storinky-nemaie-ru4' },
  {
    name: 'quickview',
    path: '/catalog',
    viewport: true,
    act: async (page) => {
      await page
        .locator('[aria-label="Швидкий перегляд"], [aria-label="Быстрый просмотр"]')
        .first()
        .click({ force: true })
      await page.waitForSelector('[role="dialog"]', { timeout: 15000 })
    },
  },
  {
    name: 'cart-panel',
    path: IN_STOCK,
    viewport: true,
    act: async (page) => {
      await page
        .locator('.dls-pd button:visible', { hasText: /^(В кошик|В корзину)$/ })
        .first()
        .click()
      await page.waitForTimeout(800)
      await page
        .locator('button[aria-label^="Кошик"]:visible, button[aria-label^="Корзина"]:visible')
        .first()
        .click()
      await page.waitForSelector('[role="dialog"]', { timeout: 15000 })
      await page.waitForTimeout(1200)
    },
  },
  {
    name: 'checkout',
    path: IN_STOCK,
    act: async (page) => {
      await page
        .locator('.dls-pd button:visible', { hasText: /^(В кошик|В корзину)$/ })
        .first()
        .click()
      await page.waitForTimeout(800)
      await page.goto(BASE + P + '/checkout', { waitUntil: 'load' })
      await page.waitForTimeout(2500)
    },
  },
  // ≥1360 (`wide`): the desktop header row (nav, hours) and the mega menu.
  { name: 'home-wide', path: '/', only: 1536 },
  {
    name: 'megamenu',
    path: '/',
    only: 1536,
    viewport: true,
    act: async (page) => {
      await page
        .locator('header button:visible', { hasText: /^(Каталог)$/ })
        .first()
        .click()
      await page.waitForSelector('[role="dialog"][aria-label]', { timeout: 15000 })
      await page.waitForTimeout(1200)
    },
  },
  // < 1360: the menu behind the burger.
  {
    name: 'menu',
    path: '/',
    only: 1280,
    viewport: true,
    act: async (page) => {
      await page.locator('button[aria-label="Меню"]:visible').first().click()
      await page.waitForTimeout(1200)
    },
  },
  {
    name: 'mobile-menu',
    path: '/',
    only: 390,
    viewport: true,
    act: async (page) => {
      await page.locator('[aria-label="Меню"]:visible').first().click()
      await page.waitForTimeout(1200)
    },
  },
  {
    name: 'callback',
    path: '/',
    viewport: true,
    act: async (page, w) => {
      if (w < 768) {
        await page.locator('[aria-label="Меню"]:visible').first().click()
        await page.waitForTimeout(800)
      }
      await page
        .locator('button:visible', { hasText: /^(Замовити дзвінок|Заказать звонок)$/ })
        .first()
        .click()
      await page.waitForSelector('[role="dialog"]', { timeout: 15000 })
      await page.waitForTimeout(800)
    },
  },
]

const CALM = `*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}video{visibility:hidden!important}`

async function settle(page, full) {
  // Client-fetched lists (Обране, «Ще на ваше авто», «Ви дивилися»): let the
  // fetches land before measuring the page.
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(1500)
  await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()))
  await page.evaluate(() => document.fonts.ready)
  if (full) {
    // lazy images: walk the page down and back
    await page.evaluate(async () => {
      const h = document.documentElement.scrollHeight
      for (let y = 0; y < h; y += 500) {
        window.scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 60))
      }
      window.scrollTo(0, 0)
    })
  }
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
  await page.evaluate(async () => {
    await Promise.all(
      [...document.images].map((i) =>
        i.complete
          ? null
          : new Promise((r) => {
              i.onload = i.onerror = r
              setTimeout(r, 5000)
            }),
      ),
    )
  })
  await page.waitForTimeout(700)
  await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()))
}

mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const fails = []
for (const spec of PAGES) {
  if (filter && !filter.split(',').includes(spec.name)) continue
  for (const w of spec.only ? [spec.only] : widths) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: w < 768 ? 844 : w > 1400 ? 864 : 800 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      locale: 'uk-UA',
      timezoneId: 'Europe/Kyiv',
    })
    if (spec.wishlist) {
      const ids = JSON.stringify(spec.wishlist)
      await ctx.addInitScript((v) => localStorage.setItem('dls_wishlist', v), ids)
    }
    const page = await ctx.newPage()
    const file = path.join(out, `${spec.name}-${w}.png`)
    try {
      await page.goto(BASE + P + spec.path, { waitUntil: 'load', timeout: 180000 })
      await page.addStyleTag({ content: CALM })
      if (spec.ready) await page.waitForFunction(spec.ready, null, { timeout: 30000 })
      await settle(page, !spec.viewport)
      if (spec.act) {
        await spec.act(page, w)
        await page.addStyleTag({ content: CALM })
        await settle(page, false)
      }
      await page.screenshot({ path: file, fullPage: !spec.viewport })
      console.log('ok', file)
    } catch (e) {
      fails.push(`${spec.name}-${w}: ${String(e).split('\n')[0]}`)
      console.log('FAIL', file, String(e).split('\n')[0])
    }
    await ctx.close()
  }
}
await browser.close()
if (fails.length) {
  console.log('failed:\n' + fails.join('\n'))
  process.exit(1)
}
