'use client'

/**
 * «Замовити дзвінок» opener. The header button and the mobile-menu button fire
 * `openCallback()`; the CallbackHost (mounted once in the layout) catches the
 * window event, lazy-loads the dialog and shows it — the quick-view pattern.
 */

export const CALLBACK_EVENT = 'dls:callback'

export function openCallback(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(CALLBACK_EVENT))
}
