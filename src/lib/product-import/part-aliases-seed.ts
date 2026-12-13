/**
 * Plan of `seed:part-aliases` (owner 13.12, 26.2a): starting synonyms go only to
 * part types whose `aliases` are empty — a type the admin has already given
 * synonyms is never touched, so a repeated run changes nothing. Names of the
 * source that match no type are reported (renamed in the admin).
 */

export type TypeAliasesNow = { id: number; name: string; aliases: string[] }

export type AliasesPlan = {
  /** Types to fill: id, name, synonyms to write. */
  fill: { id: number; name: string; aliases: string[] }[]
  /** Types that already have synonyms — left as they are. */
  kept: string[]
  /** Source names with no such type. */
  unknown: string[]
}

export function planPartAliases(
  types: TypeAliasesNow[],
  source: Record<string, string[]>,
): AliasesPlan {
  const byName = new Map(types.map((t) => [t.name.trim(), t]))
  const plan: AliasesPlan = { fill: [], kept: [], unknown: [] }
  for (const [name, aliases] of Object.entries(source)) {
    const t = byName.get(name.trim())
    if (!t) plan.unknown.push(name)
    else if (t.aliases.length) plan.kept.push(name)
    else plan.fill.push({ id: t.id, name: t.name, aliases: [...new Set(aliases)] })
  }
  return plan
}
