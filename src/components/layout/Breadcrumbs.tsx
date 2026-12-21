import Link from 'next/link'

import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * Breadcrumbs. Server component; the last crumb is the current page (no link).
 * Slash separators as real text nodes (no ::before). `onDark` — over a photo
 * (the «Вакансії» first screen, STAGE_VACANCIES, owner 08.12): light text.
 */
export type Crumb = { label: string; href?: string }

export function Breadcrumbs({
  items,
  onDark = false,
  locale = 'uk',
}: {
  items: Crumb[]
  onDark?: boolean
  locale?: Locale
}) {
  const muted = onDark ? 'var(--color-neutral-300)' : 'var(--color-neutral-500)'
  const current = onDark ? 'var(--color-neutral-0)' : 'var(--color-neutral-900)'
  const sep = onDark ? 'var(--color-neutral-300)' : 'var(--color-neutral-400)'
  return (
    <nav aria-label={getDictionary(locale).common.breadcrumbs} className="font-sans">
      <ol
        className="flex flex-wrap items-center"
        style={{ gap: 'var(--space-8)', margin: 0, padding: 0, listStyle: 'none' }}
      >
        {items.map((it, i) => {
          const last = i === items.length - 1
          return (
            <li
              key={`${it.label}-${i}`}
              className="flex items-center"
              style={{ gap: 'var(--space-8)' }}
            >
              {it.href && !last ? (
                <Link
                  href={it.href}
                  className="no-underline"
                  style={{ fontSize: 'var(--text-14)', color: muted }}
                >
                  <span className="dls-underline">{it.label}</span>
                </Link>
              ) : (
                <span
                  aria-current={last ? 'page' : undefined}
                  style={{ fontSize: 'var(--text-14)', color: last ? current : muted }}
                >
                  {it.label}
                </span>
              )}
              {last ? null : (
                <span aria-hidden="true" style={{ color: sep }}>
                  /
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
