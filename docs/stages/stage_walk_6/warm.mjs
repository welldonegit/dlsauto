const base = process.argv[2]
const paths = ['/', '/ru', '/catalog']
const t = async (p) => { const s = performance.now(); await (await fetch(base + p)).text(); return performance.now() - s }
for (const p of paths) for (let i = 0; i < 3; i++) await t(p)
const res = Object.fromEntries(paths.map((p) => [p, []]))
for (let i = 0; i < 30; i++) for (const p of paths) res[p].push(await t(p))
for (const p of paths) { const s = res[p].sort((a, b) => a - b); console.log(p, 'median', s[15].toFixed(1), 'min', s[0].toFixed(1)) }
