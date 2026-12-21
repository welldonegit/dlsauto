'use client'

import type { ReactNode } from 'react'

import { CheckIcon, CloseIcon } from './icons'
import { useDictionary } from '@/i18n/useLocale'

/**
 * Toast — bottom-right status card (PROJECT_CONTEXT §3). Controlled by `open`;
 * slides/fades in with transform/opacity only. Optional action + dismiss.
 * `status="success"` adds a green check before the text that pops in (scale +
 * opacity, `--duration-300`; the global reduced-motion rule turns it off).
 * `statusKey` re-mounts the check so it re-plays when a new toast replaces an
 * open one.
 */
export function Toast({
  open,
  title,
  description,
  onClose,
  status,
  statusKey,
}: {
  open: boolean
  title: ReactNode
  description?: ReactNode
  onClose?: () => void
  status?: 'success'
  statusKey?: number
}) {
  const dict = useDictionary()
  const text = (
    <>
      <p
        style={{
          margin: 0,
          fontSize: 'var(--text-14)',
          lineHeight: 'var(--text-14--line-height)',
          fontWeight: 600,
        }}
      >
        {title}
      </p>
      {description ? (
        <p
          style={{
            margin: 'var(--space-2) 0 0',
            fontSize: 'var(--text-13)',
            lineHeight: 'var(--text-13--line-height)',
            color: 'var(--color-neutral-600)',
          }}
        >
          {description}
        </p>
      ) : null}
    </>
  )
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed font-sans"
      style={{
        right: 'var(--space-24)',
        // Lifted above the product page's sticky buy bar while it is shown
        // (globals.css, `--dls-toast-bottom`); otherwise the usual 24.
        bottom: 'var(--dls-toast-bottom, var(--space-24))',
        zIndex: 1000,
        width: 'var(--space-320)',
        maxWidth: 'calc(100vw - var(--space-32))',
        boxSizing: 'border-box',
        padding: `var(--space-16) var(--space-48) var(--space-16) var(--space-16)`,
        background: 'var(--color-neutral-white)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-md)',
        color: 'var(--color-neutral-900)',
        opacity: open ? 1 : 0,
        transform: open ? 'translateY(0)' : 'translateY(var(--space-12))',
        pointerEvents: open ? 'auto' : 'none',
        visibility: open ? 'visible' : 'hidden',
        transition: `opacity var(--duration-300) var(--ease-brand), transform var(--duration-300) var(--ease-brand)`,
      }}
    >
      {status === 'success' ? (
        <div className="flex" style={{ gap: 'var(--space-12)' }}>
          <span
            key={statusKey}
            aria-hidden="true"
            className="flex shrink-0"
            style={{
              color: 'var(--color-success)',
              animation: open
                ? 'dls-toast-check var(--duration-300) var(--ease-brand) both'
                : 'none',
            }}
          >
            <CheckIcon size="20" />
          </span>
          <div className="min-w-0">{text}</div>
        </div>
      ) : (
        text
      )}
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={dict.common.close}
          className="absolute inline-flex cursor-pointer items-center justify-center"
          style={{
            top: 'var(--space-8)',
            right: 'var(--space-8)',
            width: 'var(--control-h-32)',
            height: 'var(--control-h-32)',
            padding: 0,
            border: 'none',
            borderRadius: 'var(--radius-full)',
            background: 'transparent',
            color: 'var(--color-neutral-600)',
          }}
        >
          <CloseIcon size="16" />
        </button>
      ) : null}
    </div>
  )
}
