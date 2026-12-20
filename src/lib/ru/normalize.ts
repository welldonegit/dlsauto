/**
 * Canonical form of a dictionary term (STAGE_RU_1): lower case (uk), trimmed,
 * single spaces, one apostrophe. The translator compares source words in the
 * same form, so «Фара» / «ФАРА» / «фара» and «зʼєднання» / «з'єднання» meet one
 * dictionary entry.
 */
const APOSTROPHES = /[\u0027\u2019\u02BC\u0060\u00B4\u2018]/g

export function normalizeApostrophes(s: string): string {
  return s.replace(APOSTROPHES, "'")
}

export function normalizeTerm(s: string): string {
  return normalizeApostrophes(s).toLocaleLowerCase('uk').trim().replace(/\s+/g, ' ')
}
