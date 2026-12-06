/**
 * Batch-4 stand run (STAGE_WALKTHROUGH_FIXES_4): measurements + screenshots
 * against a prod web image. Runs inside mcr.microsoft.com/playwright with the
 * repo mounted at /workspaces/dlsauto.
 *
 *   BASE=http://wt4-before:3000 TAG=before node stand.mjs [job,job…]
 *
 * Jobs: heights, checkout, phone, telegram, toast, focus, chrome, export, submit.
 */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'

const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')

const ROOT = '/workspaces/dlsauto'
const OUT = join(ROOT, 'docs/stages/stage_walkthrough_4')
const BASE = process.env.BASE
const TAG = process.env.TAG
const JOBS = (process.argv[2] || 'heights,checkout,phone,telegram,toast,focus,chrome').split(',')
const PRODUCT = '/product/turbina-ford-ranger-2-5-ditc-16v-mazda-bt-50-2006-2012-4943873'
let result = {}
try {
  result = JSON.parse(await readFile(join(OUT, `result-${TAG}.json`), 'utf8'))
} catch {}
let ipSeq = 10

// randomUUID (checkout idempotency key) needs a secure context; the stand is plain http
const browser = await chromium.launch({
  args: [`--unsafely-treat-insecure-origin-as-secure=${BASE}`],
})
async function open(width, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 768 ? 844 : 900 },
    extraHTTPHeaders: { 'x-forwarded-for': `10.4.${TAG === 'before' ? 1 : 2}.${ipSeq++}` },
    reducedMotion: 'reduce',
    ...opts,
  })
  const page = await ctx.newPage()
  return { ctx, page }
}
const shot = (el, name) => el.screenshot({ path: join(OUT, `${name}-${TAG}.png`) })
const box = async (loc) => {
  const b = await loc.boundingBox()
  return b ? Math.round(b.height * 100) / 100 : null
}
const settle = (page) => page.waitForTimeout(600)

// --- seeded cart for the checkout ------------------------------------------
const CART = {
  v: 1,
  ts: Date.now(),
  items: [
    {
      sku: 'FR06-0003',
      name: 'Турбіна',
      donor: 'Ford Ranger',
      oem: null,
      price: 1500,
      photo: null,
      city: 'Запоріжжя',
      qty: 1,
      maxQty: 1,
      addedAt: Date.now(),
    },
  ],
}
const seedCart = (page) =>
  page.addInitScript((c) => localStorage.setItem('dls_cart', JSON.stringify(c)), CART)

// --- forms: field / button height ------------------------------------------
async function formHeights(width) {
  const r = {}
  {
    const { ctx, page } = await open(width)
    await page.goto(`${BASE}/contacts`, { waitUntil: 'networkidle' })
    const f = page.locator('footer form')
    await f.scrollIntoViewIfNeeded()
    r.footer = {
      field: await box(f.locator('input[type=tel]').locator('..')),
      button: await box(f.locator('button[type=submit]')),
    }
    await shot(f, `form-footer-${width}`)
    const c = page.locator('main form').first()
    await c.scrollIntoViewIfNeeded()
    r.contacts = {
      field: await box(c.locator('input').first().locator('..')),
      phone: await box(c.locator('input[type=tel]').locator('..')),
      button: await box(c.locator('button[type=submit]')),
    }
    await shot(c, `form-contacts-${width}`)
    await ctx.close()
  }
  {
    const { ctx, page } = await open(width)
    await page.goto(`${BASE}/search?q=zzqqxxyy`, { waitUntil: 'networkidle' })
    const c = page.locator('main form').first()
    await c.scrollIntoViewIfNeeded()
    r.search = {
      field: await box(c.locator('input').first().locator('..')),
      phone: await box(c.locator('input[type=tel]').locator('..')),
      button: await box(c.locator('button[type=submit]')),
    }
    await shot(c, `form-search-${width}`)
    await ctx.close()
  }
  {
    const { ctx, page } = await open(width)
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
    if (width < 768) {
      await page.locator('header button[aria-label="Меню"]').first().click()
      await settle(page)
      await page
        .locator('button:not([type=submit]):visible', { hasText: 'Замовити дзвінок' })
        .first()
        .click()
    } else {
      await page.locator('header').getByRole('button', { name: 'Замовити дзвінок' }).first().click()
    }
    await settle(page)
    const d = page.locator('[role=dialog][aria-modal=true]:has(input[type=tel]) form')
    r.dialog = {
      field: await box(d.locator('input').first().locator('..')),
      phone: await box(d.locator('input[type=tel]').locator('..')),
      button: await box(d.locator('button[type=submit]')),
    }
    await shot(page.locator('[role=dialog][aria-modal=true]:has(input[type=tel])'), `form-dialog-${width}`)
    await ctx.close()
  }
  {
    const { ctx, page } = await open(width)
    await seedCart(page)
    await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' })
    r.checkout = {
      field: await box(page.locator('#co-name').locator('..')),
      phone: await box(page.locator('#co-phone').locator('..')),
      button: await box(page.locator('.dls-co__cta:visible').first()),
    }
    await ctx.close()
  }
  return r
}

// --- jobs ---------------------------------------------------------------------
const jobs = {
  async order() {
    const sent = {}
    // checkout → order (pickup, first payment option), with an email
    {
      const { ctx, page } = await open(1280)
      await seedCart(page)
      // stand is plain http (not a secure context) → no crypto.randomUUID,
      // which the checkout uses for its idempotency key; the site itself is https.
      await page.addInitScript(() => {
        if (!crypto.randomUUID)
          crypto.randomUUID = () =>
            '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
              (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16),
            )
      })
      await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' })
      sent.secureContext = await page.evaluate(() => window.isSecureContext)
      await page.locator('#co-name').fill('Тестовий Покупець')
      await page.locator('#co-phone').pressSequentially('671112233')
      await page.locator('#co-email').fill('buyer.wt4@example.com')
      await page.getByRole('radio', { name: /Самовивіз/ }).first().click()
      await settle(page)
      await page.locator('.dls-co__payRadio').first().click()
      await page.locator('.dls-co__agree input[type=checkbox]:visible').first().check()
      sent.ctaAriaDisabled = await page.locator('.dls-co__cta:visible').first().getAttribute('aria-disabled')
      page.on("console", (m) => console.error("CONSOLE", m.text().slice(0, 200)));
      page.on("response", (r) => r.request().method() === "POST" && console.error("POST", r.status(), r.url()));
      await page.locator('.dls-co__cta:visible').first().click()
      await page.waitForURL(/\/order\//, { timeout: 60000 }).catch(async (e) => {
        await page.screenshot({ path: join(OUT, `submit-order-fail-${TAG}.png`), fullPage: true })
        throw e
      })
      sent.order = page.url()
      await page.screenshot({ path: join(OUT, `submit-order-1280-${TAG}.png`) })
      await ctx.close()
    }
    result.order = sent
  },
  async submit() {
    const sent = {}
    const phoneIn = (loc, digits) => loc.pressSequentially(digits)
    for (const w of [1280, 390]) {
      // footer
      {
        const { ctx, page } = await open(w)
        await page.goto(`${BASE}/contacts`, { waitUntil: 'networkidle' })
        const f = page.locator('footer form')
        await f.scrollIntoViewIfNeeded()
        await phoneIn(f.locator('input[type=tel]'), w === 1280 ? '671110001' : '671110002')
        await f.locator('button[type=submit]').click()
        await page.locator('footer [role=status]').waitFor({ timeout: 10000 })
        sent[`footer-${w}`] = true
        await ctx.close()
      }
      // Контакти + empty search (same form)
      for (const [key, url, ph] of [
        ['contacts', '/contacts', w === 1280 ? '671110003' : '671110004'],
        ['search', '/search?q=zzqqxxyy', w === 1280 ? '671110005' : '671110006'],
      ]) {
        const { ctx, page } = await open(w)
        await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' })
        const c = page.locator('main form').first()
        await c.scrollIntoViewIfNeeded()
        await c.locator('input').nth(0).fill('Ford Ranger 2009')
        if (key === 'contacts') await c.locator('input').nth(1).fill('фара ліва (тест wt4)')
        await phoneIn(c.locator('input[type=tel]'), ph)
        await c.locator('button[type=submit]').click()
        await page.locator('main [role=status]').first().waitFor({ timeout: 10000 })
        sent[`${key}-${w}`] = true
        await ctx.close()
      }
      // «Замовити дзвінок» dialog
      {
        const { ctx, page } = await open(w)
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
        if (w < 768) {
          await page.locator('header button[aria-label="Меню"]').first().click()
          await settle(page)
          await page
            .locator('button:not([type=submit]):visible', { hasText: 'Замовити дзвінок' })
            .first()
            .click()
        } else {
          await page.locator('header').getByRole('button', { name: 'Замовити дзвінок' }).first().click()
        }
        await settle(page)
        const d = page.locator('[role=dialog][aria-modal=true]:has(input[type=tel])')
        await d.locator('input').first().fill('Тестовий')
        await phoneIn(d.locator('input[type=tel]'), w === 1280 ? '671110007' : '671110008')
        await d.locator('button[type=submit]').click()
        await page.waitForTimeout(2000)
        await shot(page.locator('[role=dialog][aria-modal=true]').last(), `submit-dialog-${w}`)
        sent[`dialog-${w}`] = true
        await ctx.close()
      }
    }
    result.submit = sent
  },
  async heights() {
    result.heights = { 390: await formHeights(390), 1280: await formHeights(1280) }
  },
  async checkout() {
    for (const w of [390, 1280]) {
      const { ctx, page } = await open(w)
      await seedCart(page)
      await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' })
      await settle(page)
      // the checkout itself, without the footer (its form changed in step 1)
      await shot(page.locator('main').first(), `checkout-${w}`)
      await ctx.close()
    }
  },
  async phone() {
    result.phone = {}
    for (const w of [390, 1280]) {
      const { ctx, page } = await open(w)
      await page.goto(`${BASE}/contacts`, { waitUntil: 'networkidle' })
      const f = page.locator('footer form')
      await f.scrollIntoViewIfNeeded()
      const input = f.locator('input[type=tel]')
      await page.mouse.move(0, 0)
      await shot(f, `phone-${w}-1-empty`)
      await input.focus()
      await settle(page)
      await shot(f, `phone-${w}-2-focus`)
      await input.pressSequentially('671234567')
      await page.locator('footer').click({ position: { x: 2, y: 2 } })
      await settle(page)
      await shot(f, `phone-${w}-3-filled`)
      await input.fill('')
      await f.locator('button[type=submit]').click()
      await settle(page)
      await shot(f, `phone-${w}-4-error`)
      result.phone[w] = {
        label: await f.locator('label').filter({ hasText: 'Телефон' }).count(),
        ariaLabel: await input.getAttribute('aria-label'),
        placeholder: await input.getAttribute('placeholder'),
      }
      await ctx.close()
    }
  },
  async telegram() {
    const { ctx, page } = await open(1280)
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
    result.telegram = {
      header: await page.locator('header a[aria-label=Telegram]').first().getAttribute('href'),
      footer: await page.locator('footer a[aria-label=Telegram]').first().getAttribute('href'),
    }
    await ctx.close()
    const m = await open(390)
    await m.page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
    await m.page.locator('header button[aria-label="Меню"]').first().click()
    await settle(m.page)
    result.telegram.mobileMenu = await m.page
      .locator('a[aria-label=Telegram]:visible')
      .first()
      .getAttribute('href')
      .catch(() => null)
    await m.ctx.close()
  },
  async toast() {
    result.toast = {}
    for (const w of [390, 360]) {
      for (const kind of ['cart', 'fav', 'copy']) {
        const { ctx, page } = await open(w, { permissions: ['clipboard-read', 'clipboard-write'] })
        await page.goto(`${BASE}${PRODUCT}`, { waitUntil: 'networkidle' })
        if (kind === 'copy') {
          await page.locator('.dls-pd-copy').first().click()
        }
        for (let i = 0; i < 8; i++) {
          await page.mouse.wheel(0, 400)
          await page.waitForTimeout(150)
        }
        await page.waitForFunction(
          () => document.querySelector('.dls-pd-bar')?.getAttribute('data-in') === 'true',
          null,
          { timeout: 5000 },
        )
        if (kind === 'cart') await page.locator('.dls-pd-bar .dls-pd-buy__cart').click()
        if (kind === 'fav') await page.locator('.dls-pd-bar .dls-pd-buy__fav').click()
        // close the cart drawer if adding opened one — the toast is what we look at
        await page.waitForTimeout(700)
        const drawer = await page.locator('[role=dialog][aria-modal=true]:visible').count()
        if (drawer) await page.keyboard.press('Escape')
        await page.waitForTimeout(400)
        const geo = await page.evaluate(() => {
          const t = document.querySelector('[role=status][aria-live=polite]')
          const b = document.querySelector('.dls-pd-bar')
          const tr = t?.getBoundingClientRect()
          const br = b?.getBoundingClientRect()
          const shown = t ? getComputedStyle(t).visibility === 'visible' : false
          return {
            toastShown: shown,
            toastBottom: tr ? Math.round(tr.bottom) : null,
            barTop: br ? Math.round(br.top) : null,
            overlap: tr && br ? Math.max(0, Math.round(tr.bottom - br.top)) : null,
          }
        })
        result.toast[`${w}-${kind}`] = { ...geo, drawerClosed: drawer > 0 }
        await page.screenshot({ path: join(OUT, `toast-${w}-${kind}-${TAG}.png`) })
        await ctx.close()
      }
    }
  },
  async focus() {
    const { ctx, page } = await open(1280)
    await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' })
    // first card with a carousel (two or more photos → arrows exist)
    const idx = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('article')]
      return cards.findIndex((a) => a.querySelector('button[aria-label="Наступне фото"]'))
    })
    const card = page.locator('article').nth(idx)
    await card.scrollIntoViewIfNeeded()
    await page.mouse.move(0, 0)
    // put focus just before the card, then Tab through it
    await card.evaluate((a) => {
      const s = document.createElement('button')
      s.id = 'wt4-start'
      s.textContent = 'start'
      a.parentElement.insertBefore(s, a)
      s.focus()
    })
    const stops = []
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      await page.waitForTimeout(450)
      const st = await page.evaluate(() => {
        const el = document.activeElement
        const art = el?.closest('article')
        if (!art || art.previousElementSibling?.id !== 'wt4-start') return null
        // visible = no ancestor (up to the card) with opacity 0 / visibility hidden
        let visible = true
        for (let n = el; n && n !== art.parentElement; n = n.parentElement) {
          const cs = getComputedStyle(n)
          if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) visible = false
        }
        return {
          label: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 40),
          tag: el.tagName,
          visible,
        }
      })
      if (!st) break
      stops.push(st)
    }
    await page.locator('#wt4-start').focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.waitForTimeout(500)
    await shot(card, 'focus-card-3rd-tab')
    // mouse: hover, click «Наступне фото», the active dot moves
    await page.mouse.move(0, 0)
    await page.locator('#wt4-start').focus()
    await page.locator('#wt4-start').evaluate((b) => b.blur())
    await card.hover()
    await page.waitForTimeout(500)
    const dot = () =>
      card.evaluate((a) => {
        const dots = [...a.querySelectorAll('span')].filter(
          (s) => s.style.borderRadius === 'var(--radius-full)' && s.style.width === 'var(--space-8)',
        )
        return dots.findIndex((s) => s.style.background.includes('neutral-900'))
      })
    const before = await dot()
    await card.locator('button[aria-label="Наступне фото"]').click()
    await page.waitForTimeout(1000)
    const after = await dot()
    await shot(card, 'focus-card-hover')
    result.focus = {
      stops,
      total: stops.length,
      invisible: stops.filter((s) => !s.visible).length,
      mouse: { dotBefore: before, dotAfterNext: after },
    }
    await ctx.close()
  },
  async chrome() {
    for (const w of [390, 1280, 1536]) {
      const { ctx, page } = await open(w)
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
      await settle(page)
      await shot(page.locator('header').first(), `chrome-header-${w}`)
      const f = page.locator('footer').first()
      await f.scrollIntoViewIfNeeded()
      await settle(page)
      await shot(f, `chrome-footer-${w}`)
      await ctx.close()
    }
  },
}

for (const j of JOBS) {
  delete result[`${j}Error`]
  try {
    await jobs[j]()
  } catch (e) {
    result[`${j}Error`] = String(e).slice(0, 500)
  }
}
await browser.close()
await writeFile(join(OUT, `result-${TAG}.json`), JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
