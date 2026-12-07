// usage: node verify-tabs.mjs <baseUrl> <db> <locale> [limit] [--fetch=node|docker:<net>]
import { execFileSync } from 'node:child_process'
const [base, db, locale = 'uk', limitArg = '12'] = process.argv.slice(2)
const LIMIT = Number(limitArg)
const sql = (q) =>
  execFileSync('docker', ['exec', '-i', 'dlsauto-postgres', 'psql', '-U', 'dlsauto', '-d', db, '-At', '-F', '\t', '-c', q], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map((l) => l.split('\t'))
const prefix = locale === 'uk' ? '' : '/ru'
const html = await (await fetch(`${base}${prefix}/`)).text()
const tabs = [...html.replaceAll('\\"', '"').matchAll(/"key":"([^"]*)","label":"([^"]*)","logo":[^,]*,"count":(\d+)/g)].map((m) => ({ key: m[1], label: m[2], count: +m[3] }))
let ok = true
const changes = []
for (const body of ['pickup', 'suv']) {
  const models = sql(`select m.id, m.slug, (select count(*) from products p where p.model_id=m.id and p.status='in_stock' and p.quantity>0) from models m where m.body_type='${body}' and m.published order by m._order`)
  const exp = models.filter((m) => +m[2] > 0)
  const seen = tabs.filter((t) => exp.some((m) => m[1] === t.key))
  const order = exp.map((m) => m[1]).join(',') === seen.map((t) => t.key).join(',')
  console.log(`${body}: tabs ${seen.length}/${exp.length} order ${order ? 'OK' : 'DIFF'}`)
  if (!order) ok = false
  for (const [id, slug, cnt] of exp) {
    const t = tabs.find((x) => x.key === slug)
    const r = await (await fetch(`${base}/api/home/vehicle-cards?body=${body}&model=${slug}&locale=${locale}`)).json()
    const got = (r.cards ?? []).map((c) => c.sku)
    const inStock = `p.model_id=${id} and p.status='in_stock' and p.quantity>0`
    const hasPhoto = `exists(select 1 from products_rels r where r.parent_id=p.id and r.path='photos' and r.media_id is not null)`
    const oldL = sql(`select p.sku from products p where ${inStock} order by p.created_at desc limit ${LIMIT}`).map((x) => x[0])
    const pins = (process.env['PINS_' + body.toUpperCase()] ?? '').split(',').filter(Boolean)
    const pinSkus = []
    for (const pid of pins) {
      const r = sql(`select p.sku from products p where p.id=${pid} and ${inStock}`)
      if (r.length && !pinSkus.includes(r[0][0])) pinSkus.push(r[0][0])
    }
    const autoL = sql(`select p.sku from products p where ${inStock} order by ${hasPhoto} desc, p.created_at desc limit ${LIMIT + pinSkus.length}`).map((x) => x[0])
    const newL = [...pinSkus, ...autoL.filter((s) => !pinSkus.includes(s))].slice(0, LIMIT)
    const cntOk = t && t.count === +cnt
    const listOk = got.join(',') === newL.join(',')
    if (!cntOk || !listOk) ok = false
    const out = oldL.filter((s) => !newL.includes(s)), inn = newL.filter((s) => !oldL.includes(s))
    const reordered = !out.length && oldL.join(',') !== newL.join(',')
    if (out.length || reordered) changes.push(`${slug}: out [${out.join(' ')}] in [${inn.join(' ')}]${reordered ? ' (reordered)' : ''}`)
    console.log(`  ${slug}${pinSkus.length ? ' pins[' + pinSkus.join(' ') + ']' : ''} count ${t?.count}/${cnt} ${cntOk ? 'OK' : 'DIFF'} · cards ${got.length} ${listOk ? 'OK' : 'DIFF ' + got.join(' ') + ' vs ' + newL.join(' ')}`)
  }
}
console.log('changes vs old rule (step 2):\n' + (changes.join('\n') || '  none'))
console.log(ok ? 'ALL OK' : 'MISMATCH')
