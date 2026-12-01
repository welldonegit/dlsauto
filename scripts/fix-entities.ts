import './load-env'

import { getPayload } from 'payload'

import config from '../src/payload.config'
import { decodeEntities } from '../src/integrations/prom/xlsx'
import type { Locale } from '../src/i18n/config'

/**
 * One-off repair (01.12): early imports stored product `name`/`description` with
 * undecoded HTML entities (`&ndash;`, `&mdash;`, `&bull;`, `&rsquo;`, `&times;`)
 * because the xlsx reader's NAMED map lacked them. The reader is fixed now; this
 * backfills the data already in the DB.
 *
 *   pnpm tsx scripts/fix-entities.ts            — dry run (report only)
 *   pnpm tsx scripts/fix-entities.ts --write    — apply the decode in place
 *
 * Idempotent and non-destructive: it re-runs `decodeEntities` on the *stored*
 * text, replacing only the literal entity tokens — a manual edit without raw
 * entities is untouched. Per locale (uk + ru); only changed fields are written.
 */

const LOCALES: Locale[] = ['uk', 'ru']

/** Decode entities inside every text node of a lexical richText tree (mutates a clone). */
function decodeRichText(value: unknown): { value: unknown; changed: boolean } {
  let changed = false
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk)
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = { ...(node as Record<string, unknown>) }
      if (typeof out.text === 'string') {
        const dec = decodeEntities(out.text)
        if (dec !== out.text) {
          out.text = dec
          changed = true
        }
      }
      if (Array.isArray(out.children)) out.children = out.children.map(walk)
      if (out.root) out.root = walk(out.root)
      return out
    }
    return node
  }
  const value2 = walk(value)
  return { value: value2, changed }
}

async function main() {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })

  let scanned = 0
  const touched = new Set<number>()
  let nameFixes = 0
  let descFixes = 0

  for (const locale of LOCALES) {
    let page = 1
    for (;;) {
      const res = await payload.find({
        collection: 'products',
        where: { promId: { exists: true } },
        locale,
        limit: 100,
        page,
        depth: 0,
      })
      for (const doc of res.docs) {
        if (locale === 'uk') scanned += 1
        const data: Record<string, unknown> = {}

        if (typeof doc.name === 'string') {
          const dec = decodeEntities(doc.name)
          if (dec !== doc.name) {
            data.name = dec
            nameFixes += 1
          }
        }
        if (doc.description) {
          const { value, changed } = decodeRichText(doc.description)
          if (changed) {
            data.description = value
            descFixes += 1
          }
        }

        if (Object.keys(data).length) {
          touched.add(doc.id as number)
          if (write) {
            await payload.update({
              collection: 'products',
              id: doc.id as number,
              locale,
              data: data as never,
            })
          }
        }
      }
      if (!res.hasNextPage) break
      page += 1
    }
  }

  console.log(
    `${write ? 'WRITE' : 'DRY RUN'} — products scanned ${scanned}, products changed ${touched.size}` +
      ` (name fixes ${nameFixes}, description fixes ${descFixes}, both locales)`,
  )
  if (write) {
    console.log(
      '\n⚠ Written directly to the DB (no revalidation hook). Clear the cache:\n' +
        '  prod — restart web; dev — `find .next -mindepth 1 -delete`.',
    )
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
