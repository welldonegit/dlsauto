// usage: node perf.mjs <baseUrl> <secret>
import { createHash } from 'node:crypto'
const [base, secret] = process.argv.slice(2)
const token = createHash('sha256').update('dls-internal-revalidate:' + secret).digest('hex')
const reset = async (tags) => {
  const r = await fetch(`${base}/api/internal/revalidate`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dls-internal-token': token }, body: JSON.stringify({ tags }) })
  if (!r.ok) throw new Error('revalidate ' + r.status)
}
const time = async (path) => { const t = performance.now(); const r = await fetch(base + path); const b = await r.text(); return { ms: performance.now() - t, b, status: r.status } }
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return (s[4] + s[5]) / 2 }
for (const path of ['/', '/ru']) {
  for (let i = 0; i < 3; i++) await time(path)
  const warm = []; let body = ''
  for (let i = 0; i < 10; i++) { const r = await time(path); warm.push(r.ms); body = r.b }
  await reset(['products'])
  const first = await time(path)
  const rsc = [...body.matchAll(/<script>(self\.__next_f\.push\([\s\S]*?)<\/script>/g)].reduce((n, m) => n + Buffer.byteLength(m[1]), 0)
  console.log(`${path}: status ${first.status} warm median ${med(warm).toFixed(1)} ms · first after products reset ${first.ms.toFixed(0)} ms · HTML ${(Buffer.byteLength(body) / 1024).toFixed(0)} KB · RSC ${(rsc / 1024).toFixed(0)} KB`)
}
