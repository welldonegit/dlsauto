import { normalizeTerm } from './normalize'

/**
 * Starter fill of «Словник перекладу» (STAGE_RU_1 step 4) from
 * `scripts/seed/ru/dictionary.json`. Only terms the collection does not have
 * yet are created; an existing row is never touched, whatever it holds — the
 * client's edits win. A repeated run plans 0 actions.
 */
export type SeedEntry = { term: string; replacement: string }

export type SeedPlan = { create: SeedEntry[]; existing: number; invalid: string[] }

export function planDictionarySeed(
  entries: SeedEntry[],
  existingTerms: Iterable<string>,
): SeedPlan {
  const have = new Set([...existingTerms].map(normalizeTerm))
  const create: SeedEntry[] = []
  const invalid: string[] = []
  let existing = 0
  for (const e of entries) {
    const term = normalizeTerm(e.term ?? '')
    const replacement = (e.replacement ?? '').trim()
    if (!term || !replacement) {
      invalid.push(String(e.term))
      continue
    }
    if (have.has(term)) {
      existing++
      continue
    }
    have.add(term)
    create.push({ term, replacement })
  }
  return { create, existing, invalid }
}

/** Journal line of a created row; `--revert` deletes it only if still as created. */
export type SeedJournalEntry = { id: number; term: string; replacement: string }

export function canRevertSeed(
  entry: SeedJournalEntry,
  now: { term?: string | null; replacement?: string | null } | null,
): boolean {
  return !!now && now.term === entry.term && (now.replacement ?? '') === entry.replacement
}
