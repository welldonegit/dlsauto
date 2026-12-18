/**
 * `pnpm prom:group-ids <export.xlsx> [--group <Номер_групи>]` — file for the
 * Prom cabinet import that sets «Ідентифікатор_групи» = «Номер_групи» on the
 * groups tab of a FRESH export (STAGE_PROM_FEED_GROUPS, FEEDS_MAPPING §1.4).
 * Without `--group` — every group; with it — the trial: one group and its
 * product rows. Nothing else in the file changes; no DB, no network. The file
 * is written next to the export (`…-group-ids-all.xlsx` / `…-group-ids-<n>.xlsx`).
 */
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'

import { PromExportError } from '../src/integrations/prom/export-match'
import { promGroupIdsFile } from '../src/integrations/prom/group-ids'

function main(): void {
  const args = process.argv.slice(2)
  const gi = args.indexOf('--group')
  const group = gi >= 0 ? args[gi + 1] : undefined
  const input = args.find((a, i) => !a.startsWith('--') && (gi < 0 || i !== gi + 1))
  if (!input || (gi >= 0 && !group)) {
    console.error('Usage: pnpm prom:group-ids <export.xlsx> [--group <Номер_групи>]')
    process.exit(2)
  }
  const { file, summary } = promGroupIdsFile(readFileSync(input), { group })
  const out = path.join(
    path.dirname(input),
    `${path.basename(input, path.extname(input))}-group-ids-${group ?? 'all'}.xlsx`,
  )
  writeFileSync(out, file)
  console.log(
    `${out}\n  groups: ${summary.groupsFilled} filled of ${summary.groupsTotal}` +
      `\n  product rows: ${summary.rowsInFile} of ${summary.rowsTotal} (unchanged)`,
  )
}

try {
  main()
} catch (e) {
  if (e instanceof PromExportError) {
    console.error(e.message)
    process.exit(1)
  }
  throw e
}
