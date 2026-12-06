import { createRequire } from 'node:module'
const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')
import { readFileSync, readdirSync } from 'node:fs'
const dir = process.argv[2]
const names = readdirSync(dir).filter((f) => f.endsWith('-before.png')).map((f) => f.replace('-before.png', ''))
const b = await chromium.launch()
const p = await b.newPage()
const out = {}
for (const n of names) {
  let a, c
  try { a = readFileSync(`${dir}/${n}-before.png`).toString('base64'); c = readFileSync(`${dir}/${n}-after.png`).toString('base64') } catch { continue }
  out[n] = await p.evaluate(async ([a, c]) => {
    const load = (s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s })
    const [ia, ic] = await Promise.all([load(a), load(c)])
    if (ia.width !== ic.width || ia.height !== ic.height) return `size ${ia.width}x${ia.height} vs ${ic.width}x${ic.height}`
    const cv = (i) => { const x = document.createElement('canvas'); x.width = i.width; x.height = i.height; const g = x.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data }
    const da = cv(ia), dc = cv(ic); let d = 0; let minY = 1e9, maxY = -1
    for (let k = 0; k < da.length; k += 4) if (da[k] !== dc[k] || da[k + 1] !== dc[k + 1] || da[k + 2] !== dc[k + 2]) { d++; const y = Math.floor(k / 4 / ia.width); minY = Math.min(minY, y); maxY = Math.max(maxY, y) }
    return d ? `${d} px differ, rows ${minY}-${maxY}` : '0 px'
  }, [a, c])
}
await b.close()
console.log(JSON.stringify(out, null, 1))
