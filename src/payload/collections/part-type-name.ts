/**
 * `partTypes.name` (STAGE_RU_3, owner 21.12): required in uk only. ru may be
 * empty — /ru then shows the uk name (Payload fallback), and `apply:ru-content
 * --revert` can put ru back to empty. The uk name feeds imports, KeyCRM and the
 * client table, so it can never be empty. Any locale other than ru is checked
 * as uk (default locale, and `locale: 'all'` writes).
 */
export function partTypeNameValidate(
  value: unknown,
  { req }: { req?: { locale?: string | null } },
): true | string {
  if (req?.locale === 'ru') return true
  return typeof value === 'string' && value.trim() ? true : 'Вкажіть назву типу українською.'
}
