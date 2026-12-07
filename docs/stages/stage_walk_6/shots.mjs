// usage (inside playwright image): node shots.mjs <base> <outDir> <tag> <switchToKey>
import { createRequire } from 'node:module'
const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')
const [base, out, tag, switchKey] = process.argv.slice(2)
const browser = await chromium.launch()
const api = async (key) => (await (await fetch(`${base}/api/home/vehicle-cards?body=pickup&model=${key}&locale=uk`)).json()).cards.map((c) => c.href)
let ok = true
for (const vp of [{ w: 390, touch: true }, { w: 1280, touch: false }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: 900 }, hasTouch: vp.touch, isMobile: vp.touch })
  const page = await ctx.newPage()
  const errs = []
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()))
  await page.goto(base + '/', { waitUntil: 'networkidle' })
  const sec = page.locator('section:has(#pickups-title)')
  await sec.scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  const rowHrefs = () => sec.locator('.dls-pc-slot').evaluateAll((els) => els.map((e) => e.querySelector('a[href]')?.getAttribute('href')))
  const tabs = await sec.locator('[role=tab]').evaluateAll((els) => els.map((e) => e.textContent))
  const firstKey = process.env.FIRST_KEY
  const initial = await rowHrefs()
  const expInit = await api(firstKey)
  const initOk = JSON.stringify(initial) === JSON.stringify(expInit)
  await sec.screenshot({ path: `${out}/${tag}-${vp.w}-initial.png` })
  // switch to another tab: tap on touch, mouse click on desktop
  const idx = Number(process.env.SWITCH_IDX)
  const tab = sec.locator('[role=tab]').nth(idx)
  await tab.scrollIntoViewIfNeeded()
  if (vp.touch) await tab.tap(); else { await tab.hover(); await tab.click() }
  await page.waitForTimeout(1200)
  const switched = await rowHrefs()
  const expSw = await api(switchKey)
  const swOk = JSON.stringify(switched) === JSON.stringify(expSw)
  await sec.screenshot({ path: `${out}/${tag}-${vp.w}-switched.png` })
  if (!initOk || !swOk || errs.length) ok = false
  console.log(`${vp.w}${vp.touch ? ' tap' : ' mouse'}: tabs ${tabs.length}; initial ${initial.length} ${initOk ? 'OK' : 'DIFF'}; switched→${switchKey} ${switched.length} ${swOk ? 'OK' : 'DIFF'}; first3 ${switched.slice(0, 3).join(' ')}; console errors ${errs.length}${errs.length ? ' ' + errs.slice(0, 2).join(' | ') : ''}`)
  await ctx.close()
}
await browser.close()
console.log(ok ? 'SHOTS OK' : 'SHOTS MISMATCH')
