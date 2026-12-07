'use client'

import type { CSSProperties, ReactNode } from 'react'

import { type ServiceVariant, openServiceDialog } from '@/lib/service-dialog'

/**
 * A button that opens a service dialog (STAGE_SERVICE_DIALOGS) — the client
 * island for server-rendered openers such as the footer СТО strip. Styling is
 * the caller's (its className/style), so the opener keeps its own look.
 */
export function ServiceDialogButton({
  variant,
  className,
  style,
  ariaLabel,
  children,
}: {
  variant: ServiceVariant
  className?: string
  style?: CSSProperties
  /** For icon-only openers (the «Що ще ми робимо» card arrow). */
  ariaLabel?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={ariaLabel}
      onClick={() => openServiceDialog(variant)}
      className={className}
      style={style}
    >
      {children}
    </button>
  )
}
