/**
 * Who sees «Аналітика» (stage 7): the roles that read orders — admin and
 * manager (`orders.access.read = isAdminOrManager`). Plain module, safe for the
 * client menu item (no Node imports).
 */
export function canSeeAnalytics(user: { role?: string | null } | null | undefined): boolean {
  return user?.role === 'admin' || user?.role === 'manager'
}
