const [base, path = '/'] = process.argv.slice(2)
const h = await (await fetch(base + path)).text()
let s = ''
for (const m of h.matchAll(/<script>self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) { const a = JSON.parse(m[1]); if (typeof a[1] === 'string') s += a[1] }
const line = s.split('\n').find((l) => l.includes('"titleId":"pickups-title"'))
console.log(path, 'pickups initial:', [...line.matchAll(/"sku":"([^"]+)"/g)].map((m) => m[1]).join(' '))
