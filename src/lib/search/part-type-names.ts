/**
 * Names a part type is recognised by in a search query (STAGE_RU_3, owner 20.12).
 * `name` is the current-locale name (uk fallback), `ukName` the uk one: on /ru a
 * query is matched by both the ru and the uk name; on uk only the uk name (as
 * before). «Синоніми назви» (aliases) are uk and always count. Empty values and
 * repeats are dropped; order — current name, uk name, aliases.
 */
export function partTypeSearchNames(
  name: string | null | undefined,
  ukName: string | null | undefined,
  aliases: (string | null | undefined)[] = [],
): string[] {
  const out: string[] = []
  for (const v of [name, ukName, ...aliases]) {
    if (v && !out.includes(v)) out.push(v)
  }
  return out
}
