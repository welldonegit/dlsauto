/**
 * Walk batch 5 stand run (STAGE_WALK_5): «Стан» facet, price slider, hero
 * mobile photo — measurements + screenshots against a prod web image. Runs in
 * mcr.microsoft.com/playwright with the repo mounted at /workspaces/dlsauto.
 *
 *   BASE=http://w5-after:3000 TAG=after node stand.mjs cond,slider,hero
 *   BASE=… TAG=after ADMIN_EMAIL=… ADMIN_PASSWORD=… node stand.mjs setmobile,heromobile
 *
 * Jobs: cond, slider, hero, setmobile (PATCH hero.mobileBackground via REST),
 * heromobile.
 */
import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')

const OUT = '/workspaces/dlsauto/docs/stages/stage_walk_5'
const BASE = process.env.BASE
const TAG = process.env.TAG
const JOBS = (process.argv[2] || 'cond,slider,hero').split(',')
const MOBILE_MEDIA = Number(process.env.MOBILE_MEDIA || 34)
let result = {}
try {
  result = JSON.parse(await readFile(join(OUT, `result-${TAG}.json`), 'utf8'))
} catch {}
const save = () => writeFile(join(OUT, `result-${TAG}.json`), JSON.stringify(result, null, 2))

const browser = await chromium.launch()
let ipSeq = 10
async function open(width) {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 768 ? 844 : 900 },
    extraHTTPHeaders: { 'x-forwarded-for': `10.5.${TAG === 'before' ? 1 : 2}.${ipSeq++}` },
    reducedMotion: 'reduce',
  })
  return { ctx, page: await ctx.newPage() }
}
const settle = (page, ms = 700) => page.waitForTimeout(ms)
const shot = (loc, name) => loc.screenshot({ path: join(OUT, `${name}-${TAG}.png`) })

async function openSheetIfNarrow(page, width) {
  if (width >= 1024) return
  // The button works only once hydrated — retry until the sheet reports shown.
  for (let i = 0; i < (TAG === 'dev' ? 2 : 10); i++) {
    await page.locator('.dls-cat__filterBtn').click()
    const ok = await page
      .waitForSelector('.dls-cat__aside[data-shown="true"]', { timeout: 2000 })
      .then(() => true)
      .catch(() => false)
    if (ok) return settle(page, 600)
  }
  // headless dev: the click does not open the sheet (CLAUDE.md) — force its state.
  console.error('sheet forced open (dev)')
  await page.evaluate(() => {
    const a = document.querySelector('.dls-cat__aside')
    a.setAttribute('data-sheet', 'true')
    a.setAttribute('data-shown', 'true')
  })
  await settle(page, 600)
}

// ------------------------------------------------------------------ «Стан»
const COND_PAGES = [
  ['catalog', '/catalog'],
  ['cat-engines', '/catalog/dvyguny'],
  ['cat-tires', '/catalog/shyny-ta-dysky'],
  ['cat-tires-cond-new', '/catalog/shyny-ta-dysky?cond=new'],
  ['catalog-cond-new', '/catalog?cond=new'],
  ['model-ranger06', '/brand/ford/ranger-2006'],
  ['model-navara-d40', '/brand/nissan/navara-d40-2005'],
  ['search-dvygun', '/search?q=' + encodeURIComponent('двигун')],
  ['search-dvygun-checked', '/search?q=' + encodeURIComponent('двигун') + '&cond=used_checked'],
]
async function condGroup(page) {
  const head = page.locator('.dls-cat__accHead', { hasText: /^Стан$/ })
  if (!(await head.count())) return { shown: false }
  if (!(await head.isVisible())) {
    await page.screenshot({ path: '/workspaces/dlsauto/docs/stages/stage_walk_5/debug.png' })
    throw new Error('Стан head not visible')
  }
  const acc = head.locator('xpath=..')
  if ((await head.getAttribute('aria-expanded')) !== 'true') {
    await head.click()
    await settle(page, 400)
  }
  const opts = await acc.locator('[role=checkbox]').evaluateAll((els) =>
    els.map((e) => ({ label: e.textContent.trim(), checked: e.getAttribute('aria-checked') })),
  )
  return { shown: true, opts, acc }
}
async function jobCond() {
  result.cond = {}
  // Listing totals per value — the counts behind the facet.
  result.condTotals = {}
  for (const [name, base] of [
    ['catalog', '/catalog'],
    ['cat-engines', '/catalog/dvyguny'],
    ['model-ranger06', '/brand/ford/ranger-2006'],
  ]) {
    for (const v of ['', 'used_checked', 'used', 'used_defects', 'new']) {
      const r = await fetch(BASE + base + (v ? `?cond=${v}` : ''))
      const html = await r.text()
      const m = html.match(/Показано (?:<!-- -->)?(\d+)(?:<!-- -->)? із (?:<!-- -->)?(\d+)/)
      result.condTotals[`${name}:${v || 'all'}`] = m ? Number(m[2]) : html.includes('Показано') ? 'unparsed' : 0
    }
  }
  for (const width of [1280, 390]) {
    for (const [name, path] of COND_PAGES) {
      const { ctx, page } = await open(width)
      console.error('cond', name, width)
      const res = await page.goto(BASE + path, { waitUntil: 'networkidle' })
      await settle(page)
      await openSheetIfNarrow(page, width)
      const g = await condGroup(page)
      const total = await page
        .locator('h1')
        .first()
        .textContent()
        .catch(() => null)
      result.cond[`${name}@${width}`] = {
        status: res.status(),
        h1: total?.trim(),
        shown: g.shown,
        opts: g.opts ?? null,
      }
      if (g.shown) await shot(g.acc, `cond-${name}-${width}`)
      // Removal of an active value that has no products.
      if (TAG !== 'before' && name.endsWith('cond-new') && g.shown) {
        await g.acc.locator('[role=checkbox]', { hasText: 'Новий' }).click()
        await page.waitForURL((u) => !u.search.includes('cond='), { timeout: 15000 }).catch(() => {})
        await settle(page)
        const after = await condGroup(page)
        result.cond[`${name}@${width}`].afterRemove = {
          url: page.url().replace(BASE, ''),
          shown: after.shown,
          opts: after.opts ?? null,
        }
      }
      await ctx.close()
    }
  }
  await save()
}

// ------------------------------------------------------------------ slider
async function sliderMeasure(page) {
  return page.evaluate(() => {
    const aside = document.querySelector('.dls-cat__aside')
    const body = document.querySelector('.dls-cat__asideBody')
    const ar = aside.getBoundingClientRect()
    const thumbs = [...document.querySelectorAll('.dls-cat__thumb')].map((t) => {
      const r = t.getBoundingClientRect()
      let clip = t.parentElement
      while (clip && !['hidden', 'clip'].includes(getComputedStyle(clip).overflowX))
        clip = clip.parentElement
      const c = clip.getBoundingClientRect()
      const hidden = Math.max(0, c.left - r.left) + Math.max(0, r.right - c.right)
      return {
        label: t.getAttribute('aria-label'),
        value: Number(t.getAttribute('aria-valuenow')),
        left: +r.left.toFixed(2),
        right: +r.right.toFixed(2),
        clipLeft: +c.left.toFixed(2),
        clipRight: +c.right.toFixed(2),
        hiddenPx: +hidden.toFixed(2),
        insidePanel: r.left >= ar.left && r.right <= ar.right,
      }
    })
    const inputs = [...document.querySelectorAll('.dls-cat__priceInput')].map((i) => {
      const r = i.getBoundingClientRect()
      return { left: +r.left.toFixed(2), right: +r.right.toFixed(2) }
    })
    const tr = document.querySelector('.dls-cat__track').getBoundingClientRect()
    const de = document.documentElement
    return {
      thumbs,
      inputs,
      track: { left: +tr.left.toFixed(2), right: +tr.right.toFixed(2), width: +tr.width.toFixed(2) },
      aside: { scrollWidth: aside.scrollWidth, clientWidth: aside.clientWidth },
      asideBody: { scrollWidth: body.scrollWidth, clientWidth: body.clientWidth },
      page: { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth },
    }
  })
}
async function jobSlider() {
  result.slider = {}
  for (const width of [1280, 390]) {
    for (const [name, path] of [
      ['ends', '/catalog'],
      ['middle', '/catalog?pmin=20000&pmax=60000'],
    ]) {
      const { ctx, page } = await open(width)
      await page.goto(BASE + path, { waitUntil: 'networkidle' })
      await settle(page)
      await openSheetIfNarrow(page, width)
      const acc = page.locator('.dls-cat__acc', { has: page.locator('.dls-cat__track') })
      const m = await sliderMeasure(page)
      result.slider[`${name}@${width}`] = m
      await shot(acc, `slider-${name}-${width}`)
      // Dragging past the track ends must still reach 100 / 120 000 ₴.
      if (name === 'middle' && TAG !== 'before') {
        const tr = m.track
        const y = (await page.locator('.dls-cat__track').boundingBox()).y + 12
        const hi = m.thumbs[1]
        await page.mouse.move((hi.left + hi.right) / 2, y)
        await page.mouse.down()
        await page.mouse.move(tr.right + 40, y, { steps: 8 })
        await page.mouse.up()
        await page.waitForURL((u) => !u.search.includes('pmax'), { timeout: 15000 }).catch(() => {})
        await settle(page)
        const lo = (await sliderMeasure(page)).thumbs[0]
        await page.mouse.move((lo.left + lo.right) / 2, y)
        await page.mouse.down()
        await page.mouse.move(tr.left - 40, y, { steps: 8 })
        await page.mouse.up()
        await page.waitForURL((u) => !u.search.includes('pmin'), { timeout: 15000 }).catch(() => {})
        await settle(page)
        const m2 = await sliderMeasure(page)
        result.slider[`dragToEnds@${width}`] = { url: page.url().replace(BASE, ''), ...m2 }
        await shot(acc, `slider-dragged-ends-${width}`)
      }
      await ctx.close()
    }
  }
  await save()
}

// ------------------------------------------------------------------ hero
async function heroRun(label) {
  const out = {}
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width)
    const imgReqs = []
    page.on('request', (r) => {
      if (r.resourceType() === 'image' && /\/_next\/image|\/api\/media\//.test(r.url()))
        imgReqs.push(decodeURIComponent(r.url().replace(BASE, '')))
    })
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    await settle(page, 1000)
    const info = await page.evaluate(() => {
      const sec = document.querySelector('section[aria-labelledby="heroB-h1"]')
      const img = sec?.querySelector('img')
      const preloads = [...document.querySelectorAll('link[rel=preload][as=image]')].map((l) => ({
        href: l.getAttribute('href'),
        imagesrcset: (l.getAttribute('imagesrcset') || '').slice(0, 140),
        media: l.getAttribute('media'),
      }))
      return { currentSrc: img?.currentSrc ?? null, preloads }
    })
    out[width] = {
      currentSrc: decodeURIComponent(info.currentSrc ?? '').replace(BASE, ''),
      preloads: info.preloads
        .filter((p) => p.imagesrcset)
        .map((p) => ({ ...p, imagesrcset: decodeURIComponent(p.imagesrcset) })),
      heroImageRequests: imgReqs.filter((u) => /hero2-33|part-pickup-hub2(?: |%20)1-16\./.test(u)),
    }
    await shot(page.locator('section[aria-labelledby="heroB-h1"]'), `${label}-${width}`)
    await ctx.close()
  }
  return out
}
async function jobHero() {
  // Raw server HTML (no JS) for the before/after comparison.
  const r = await fetch(BASE + '/', { headers: { 'x-forwarded-for': '10.5.9.9' } })
  await writeFile(join(OUT, `home-${TAG}.html`), await r.text())
  result.hero = await heroRun('hero')
  // second shot for noise control
  result.hero2 = await heroRun('hero-2')
  await save()
}
async function jobSetMobile() {
  const login = await fetch(BASE + '/api/users/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  })
  const { token } = await login.json()
  if (!token) throw new Error('login failed')
  const auth = { Authorization: `JWT ${token}` }
  // Warm the home page so the edit has to invalidate a cached render.
  await fetch(BASE + '/')
  const page = await (await fetch(BASE + '/api/pages/1?depth=0&locale=uk', { headers: auth })).json()
  const layout = page.layout.map((b) =>
    b.blockType === 'hero' ? { ...b, mobileBackground: MOBILE_MEDIA } : b,
  )
  const patch = await fetch(BASE + '/api/pages/1?locale=uk', {
    method: 'PATCH',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ layout }),
  })
  const first = await (await fetch(BASE + '/')).text()
  result.setMobile = {
    patchStatus: patch.status,
    firstRequestHasMobilePhoto: first.includes('part-pickup-hub2'),
  }
  await save()
}
async function jobHeroMobile() {
  result.heroMobile = await heroRun('hero-mobile')
  await save()
}

for (const j of JOBS) {
  if (j === 'cond') await jobCond()
  if (j === 'slider') await jobSlider()
  if (j === 'hero') await jobHero()
  if (j === 'setmobile') await jobSetMobile()
  if (j === 'heromobile') await jobHeroMobile()
}
await browser.close()
console.log(JSON.stringify(result, null, 1).slice(0, 200))
