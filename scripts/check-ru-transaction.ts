import './load-env'

import { getPayload } from 'payload'

import { writeProductRu } from '../src/lib/ru/apply'
import { ruValuesOf, ukHash, type ProductLocaleDoc } from '../src/lib/ru/products'
import { compileDict } from '../src/lib/ru/translate'
import config from '../src/payload.config'

/**
 * `pnpm check:ru-transaction [--id=<product id>]` — LOCAL check of the ru write
 * transaction (STAGE_RU_1): the ru write of one product runs with a fake uk edit
 * slipped in inside the same transaction; the write must roll back as a whole —
 * uk and ru exactly as before. Writes nothing when it passes. Not for stage or
 * prod: on failure the product keeps the fake uk name.
 */
async function run(): Promise<number> {
  const payload = await getPayload({ config })
  const arg = process.argv.find((a) => a.startsWith('--id='))
  const id = arg
    ? Number(arg.slice(5))
    : ((await payload.find({ collection: 'products', limit: 1, depth: 0, sort: 'id' })).docs[0]
        ?.id as number)
  const read = async (locale: 'uk' | 'ru') =>
    (await payload.findByID({
      collection: 'products',
      id,
      locale,
      fallbackLocale: false,
      depth: 0,
    })) as unknown as ProductLocaleDoc
  const uk0 = await read('uk')
  const ru0 = await read('ru')
  // An empty dictionary plans ru = uk text — a real write whatever ru holds now.
  const r = await writeProductRu(payload, id, compileDict([]), {
    afterWrite: async (req) => {
      await payload.update({
        collection: 'products',
        id,
        locale: 'uk',
        data: { name: `${uk0.name} [ПІДМІНА]` },
        depth: 0,
        overrideAccess: true,
        req,
      })
    },
  })
  const uk1 = await read('uk')
  const ru1 = await read('ru')
  const ukSame = ukHash(uk1) === ukHash(uk0)
  const ruSame =
    JSON.stringify([...ruValuesOf(ru1)]) === JSON.stringify([...ruValuesOf(ru0)]) &&
    JSON.stringify(uk1.ruAuto ?? null) === JSON.stringify(uk0.ruAuto ?? null)
  console.log(
    `[check:ru-transaction] product #${id}: status ${r.status}; uk same: ${ukSame}; ru same: ${ruSame}`,
  )
  const ok = r.status === 'uk-changed' && ukSame && ruSame
  console.log(`[check:ru-transaction] ${ok ? 'OK — rolled back as a whole' : 'FAIL'}`)
  return ok ? 0 : 1
}

run()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
