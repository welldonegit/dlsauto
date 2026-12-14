/**
 * Who sees «Імпорт товарів» in the admin menu (batch 26): admin and manager,
 * as the page itself (`isImportStaff`). Plain module, safe for the client menu
 * item (no Node imports).
 */
export function canSeeProductImport(user: { role?: string | null } | null | undefined): boolean {
  return user?.role === 'admin' || user?.role === 'manager'
}
