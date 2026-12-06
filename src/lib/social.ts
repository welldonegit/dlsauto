/**
 * Social / messenger link from settings, or null when it is not set (owner
 * 06.12): an icon shows only for a real link. Empty and the `#` placeholder
 * (kept in the seeded/old settings) both count as «not set».
 */
export function socialHref(v: string | null | undefined): string | null {
  const t = v?.trim()
  return t && t !== '#' ? t : null
}
