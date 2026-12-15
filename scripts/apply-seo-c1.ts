import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import { planSeoC1 } from '../src/lib/seo/apply-c1'
import type { SeoTemplateKey } from '../src/lib/seo/templates'
import config from '../src/payload.config'

/**
 * `pnpm apply:seo-c1 [--write]` — the new product description templates of SEO
 * C1 (docs/stages/STAGE_SEO_AI_C1_PROMPT.md, step 2) on an existing base (stage):
 * the `seo` global's «Товар — description» / «Продано — description», uk and ru,
 * where they still hold the old text. Default is a dry run (the plan); `--write`
 * writes it. Hand-edited templates are skipped; a repeated run changes nothing.
 * Drops the web cache at the end. Run it in the worker container.
 */
async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[apply:seo-c1] ${m}`)
  const current: Record<string, Partial<Record<SeoTemplateKey, string | null>>> = {}
  for (const locale of ['uk', 'ru'] as const) {
    current[locale] = (await payload.findGlobal({
      slug: 'seo',
      locale,
      fallbackLocale: false,
      depth: 0,
    })) as unknown as Partial<Record<SeoTemplateKey, string | null>>
  }
  const { lines, updates } = planSeoC1(current)
  const MARK = { change: '→', done: '=', skipped: '!' } as const
  for (const l of lines) log(`${MARK[l.status]} ${l.locale} ${l.key}: ${l.text}`)
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  // uk first: a ru-only write on an empty uk would not be visible as a fallback.
  for (const locale of ['uk', 'ru'] as const) {
    const data = updates[locale]
    if (!data) continue
    await payload.updateGlobal({ slug: 'seo', locale, data })
    log(`written: ${locale} ${Object.keys(data).join(', ')}`)
  }
  await revalidateWebAfterScript('apply:seo-c1')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
