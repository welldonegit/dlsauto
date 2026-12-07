// node admin.mjs pins <ids,...> | limit <n> | sell <productId>
import { readFileSync } from 'node:fs'
const base = 'http://localhost:3106'
const auth = { Authorization: 'JWT ' + readFileSync('/tmp/claude-1000/s/110788864016/scratchpad/jwt', 'utf8'), 'content-type': 'application/json' }
const [cmd, arg] = process.argv.slice(2)
if (cmd === 'sell') {
  const r = await fetch(`${base}/api/products/${arg}`, { method: 'PATCH', headers: auth, body: JSON.stringify({ status: 'sold', quantity: 0 }) })
  console.log('sell', arg, r.status, (await r.json()).doc?.status)
} else {
  const pg = (await (await fetch(`${base}/api/pages?where[slug][equals]=home&depth=0&locale=uk&draft=false`, { headers: auth })).json()).docs[0]
  const layout = pg.layout.map((b) => {
    if (b.blockType !== 'pickupsParts') return b
    return cmd === 'pins' ? { ...b, pinned: arg ? arg.split(',').map(Number) : [] } : { ...b, limit: Number(arg) }
  })
  const r = await fetch(`${base}/api/pages/${pg.id}?locale=uk`, { method: 'PATCH', headers: auth, body: JSON.stringify({ layout }) })
  const d = (await r.json()).doc
  const b = d?.layout?.find((x) => x.blockType === 'pickupsParts')
  console.log(cmd, r.status, 'pinned', JSON.stringify((b?.pinned ?? []).map((p) => (typeof p === 'object' ? p.id : p))), 'limit', b?.limit)
}
