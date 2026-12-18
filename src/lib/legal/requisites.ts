/**
 * Visibility rule of the «Реквізити» block on /oferta (polish 2, step 1): the
 * client gives no ФОП requisites, so nothing may print a placeholder. An empty
 * (or whitespace-only) value hides its row; when every value is empty the whole
 * block — heading included — is not rendered.
 *
 * Values: settings.fop (name / edrpou / address) + the shop contacts from
 * settings and the default pickup point (owner 09.12).
 */

export type Requisites = {
  name?: string | null
  edrpou?: string | null
  address?: string | null
  phone?: string | null
  email?: string | null
  shopAddress?: string | null
}

export type RequisiteKey = keyof Requisites

/** Row order of the block — the order it has been rendered in since STAGE_3A. */
export const REQUISITE_ORDER: readonly RequisiteKey[] = [
  'name',
  'edrpou',
  'address',
  'phone',
  'email',
  'shopAddress',
]

export type RequisiteRow = { key: RequisiteKey; value: string }

/** The rows to render, in order; an empty list means «no block». */
export function requisiteRows(requisites: Requisites | null | undefined): RequisiteRow[] {
  if (!requisites) return []
  const rows: RequisiteRow[] = []
  for (const key of REQUISITE_ORDER) {
    const value = requisites[key]?.trim()
    if (value) rows.push({ key, value })
  }
  return rows
}
