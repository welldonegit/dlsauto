/**
 * Service-dialog opener (STAGE_SERVICE_DIALOGS). A «Гарячі пропозиції» banner or
 * the footer СТО strip fires `openServiceDialog(variant)`; the ServiceDialogHost
 * (mounted once in the layout) catches the window event, lazy-loads the dialog
 * and shows that variant — the «Замовити дзвінок» pattern (`lib/callback`).
 * No 'use client': server components (HotOffersBlock, WhatElseWeDo) call
 * `isServiceVariant` — a client module would hand them a client reference.
 * `openServiceDialog` is called only from client components.
 */

/** Dialog variants = the lead forms they send (`LEAD_FORMS` in lib/leads/validate). */
export const SERVICE_VARIANTS = ['sto', 'fuel', 'buyout', 'car-order'] as const
export type ServiceVariant = (typeof SERVICE_VARIANTS)[number]

export const SERVICE_DIALOG_EVENT = 'dls:service-dialog'

export function isServiceVariant(v: unknown): v is ServiceVariant {
  return typeof v === 'string' && (SERVICE_VARIANTS as readonly string[]).includes(v)
}

export function openServiceDialog(variant: ServiceVariant): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<ServiceVariant>(SERVICE_DIALOG_EVENT, { detail: variant }))
}
