'use client'

import { usePathname } from 'next/navigation'
import { useState, type MouseEvent } from 'react'

import { GlobeIcon } from '@/components/ui/icons'
import { localeCookie, type Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { localePath } from '@/i18n/path'

const LANGS: { locale: Locale; code: string }[] = [
  { locale: 'uk', code: 'UA' },
  { locale: 'ru', code: 'RU' },
]

/** Remember the chosen language (DEV_CONTEXT §5); the middleware sets the same cookie per route. */
function rememberLocale(to: Locale): void {
  document.cookie = `${localeCookie}=${to}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
}

/**
 * uk/ru switch (header dark strip; mobile menu, owner 06.12). Shows the current
 * language — from the route (`locale`), never a cookie/header on the server
 * (CLAUDE.md, stage 9). An option opens the same page in the other language
 * with the same query string and remembers the choice in the locale cookie.
 * `up` opens the list above the button (bottom of the mobile menu).
 */
export function LanguageToggle({
  locale,
  dark = true,
  up = false,
}: {
  locale: Locale
  dark?: boolean
  up?: boolean
}) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname() ?? '/'
  const current = LANGS.find((l) => l.locale === locale) ?? LANGS[0]

  // Keep the query (filters, sort, page) and hash: added to the link at click
  // time, so the switch needs no useSearchParams (no Suspense boundary on every
  // page); the browser then follows the link — a full load in the new locale.
  // The list stays open while the browser follows the link: unmounting the <a>
  // inside its own click handler would cancel the navigation.
  const go = (e: MouseEvent<HTMLAnchorElement>, to: Locale) => {
    rememberLocale(to)
    if (to === locale) {
      e.preventDefault()
      setOpen(false)
      return
    }
    e.currentTarget.href = `${localePath(pathname, to)}${window.location.search}${window.location.hash}`
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={getDictionary(locale).common.language}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="flex cursor-pointer items-center font-sans font-medium"
        style={{
          height: 'var(--icon-24)',
          gap: 'var(--space-4)',
          border: 'none',
          background: 'none',
          fontSize: 'var(--text-14)',
          color: dark ? 'var(--color-neutral-300)' : 'var(--color-neutral-600)',
        }}
      >
        <GlobeIcon size="16" />
        {current.code}
      </button>
      {open ? (
        // Above the sticky main bar (z 900, later in the DOM — at z 10 it covered
        // the list) and the desktop mega-menu (900); below toasts (1000) and the
        // drawers (1100). No z-index tokens exist — literal like its neighbours.
        // mousedown is prevented so the button keeps focus: otherwise its onBlur
        // closed the list before the option's click landed (owner 06.12).
        <div
          role="listbox"
          aria-label={getDictionary(locale).common.language}
          className="absolute right-0"
          onMouseDown={(e) => e.preventDefault()}
          style={{
            zIndex: 950,
            ...(up ? { bottom: 'var(--space-32)' } : { top: 'var(--space-32)' }),
            width: 'var(--space-96)',
            padding: 'var(--space-8) 0',
            background: 'var(--color-neutral-0)',
            borderRadius: 'var(--radius-sm)',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          {LANGS.map((l) => (
            <a
              key={l.code}
              href={localePath(pathname, l.locale)}
              hrefLang={l.locale}
              role="option"
              aria-selected={l.locale === locale}
              onClick={(e) => go(e, l.locale)}
              className="flex items-center"
              style={{
                height: 'var(--control-h-40)',
                padding: '0 var(--space-16)',
                fontSize: 'var(--text-14)',
                color: 'var(--color-neutral-900)',
                textDecoration: 'none',
              }}
            >
              {l.code}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  )
}
