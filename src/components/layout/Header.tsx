'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/Button'
import { Container } from '@/components/ui/layout'
import type { Locale } from '@/i18n/config'
import type { MegaMenuData } from '@/lib/data'
import { openCart, useCartCount } from '@/lib/cart'
import { useWishlistCount } from '@/lib/wishlist'
import {
  CartIcon,
  CatalogIcon,
  ChevronDownIcon,
  CloseIcon,
  GlobeIcon,
  HeartIcon,
  MenuIcon,
  PhoneIcon,
  TelegramIcon,
  ViberIcon,
} from '@/components/ui/icons'
import { HeaderSearch } from '@/components/search/HeaderSearch'

/**
 * Site header. Identical on every page (PROJECT_CONTEXT §2): a dark top strip
 * (uk/ru switch; banner slot in season) and a white main bar (logo, Catalog
 * trigger, search, "Замовити дзвінок", favourites / cart). Three
 * layouts by width — desktop ≥1360, tablet 768–1359, mobile <768 — matching the
 * export's breakpoints, toggled with CSS. The main bar hides on scroll down and
 * reappears on scroll up (transform only). The Catalog trigger opens the catalog
 * mega-menu (DLSMegaMenu3), code-split and loaded on first open.
 */

/** Catalog mega-menu — code-split so it costs nothing until the menu is opened. */
const MegaMenu = dynamic(() => import('./MegaMenu').then((m) => m.MegaMenu), { ssr: false })

/**
 * Chrome data (phone, hours, messenger links) comes from `settings` /
 * `pickup-points` via the SiteHeader server wrapper. Defaults keep the header
 * self-contained on pages (e.g. /ui) that render it without data.
 */
export type HeaderProps = {
  phone?: string
  phoneHref?: string
  hours?: string
  telegramHref?: string
  viberHref?: string
  locale?: Locale
  menu?: MegaMenuData
  /** Dark-strip USP (DLSHeaderHero), editorial — from settings.headerNote. */
  dispatchNote?: string
  /** «Гарантія та повернення» → the Оферта returns/warranty section (no own page). */
  warrantyHref?: string
  /** Any in-stock part with a discount → the «Акції» menu item shows (owner 06.12). */
  hasPromo?: boolean
}

const DEFAULT_PHONE = '+380 96 640 13 57'
const DEFAULT_PHONE_HREF = 'tel:+380966401357'
const DEFAULT_HOURS = 'Пн–Сб 9:00–17:00'
const DEFAULT_DISPATCH_NOTE = 'Відправляємо в день замовлення'
const EMPTY_MENU: MegaMenuData = { brands: [], categories: [] }

function useScrollReveal() {
  const [hidden, setHidden] = useState(false)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      const dy = y - last
      setStuck(y > 8)
      if (y <= 8) setHidden(false)
      else if (dy > 4) setHidden(true)
      else if (dy < -4) setHidden(false)
      if (Math.abs(dy) > 4) last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return { hidden, stuck }
}

function LanguageToggle({ dark = true }: { dark?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-label="Мова"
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
        UA
      </button>
      {open ? (
        // Above the sticky main bar (z 900, later in the DOM — at z 10 it covered
        // the list) and the desktop mega-menu (900); below toasts (1000) and the
        // drawers (1100). No z-index tokens exist — literal like its neighbours.
        // mousedown is prevented so the button keeps focus: otherwise its onBlur
        // closed the list before the option's click landed (owner 06.12).
        <div
          role="listbox"
          className="absolute right-0"
          onMouseDown={(e) => e.preventDefault()}
          style={{
            zIndex: 950,
            top: 'var(--space-32)',
            width: 'var(--space-96)',
            padding: 'var(--space-8) 0',
            background: 'var(--color-neutral-0)',
            borderRadius: 'var(--radius-sm)',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          {[
            { code: 'UA', href: '/' },
            { code: 'RU', href: '/ru' },
          ].map((l) => (
            <Link
              key={l.code}
              href={l.href}
              role="option"
              onClick={() => setOpen(false)}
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
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function SocialLinks({
  color,
  telegramHref = '#',
  viberHref = '#',
}: {
  color: string
  telegramHref?: string
  viberHref?: string
}) {
  return (
    <div className="flex" style={{ gap: 'var(--space-8)' }}>
      <a
        href={telegramHref}
        aria-label="Telegram"
        className="flex items-center justify-center"
        style={{ width: 'var(--icon-24)', height: 'var(--icon-24)', color }}
      >
        <TelegramIcon size="16" />
      </a>
      <a
        href={viberHref}
        aria-label="Viber"
        className="flex items-center justify-center"
        style={{ width: 'var(--icon-24)', height: 'var(--icon-24)', color }}
      >
        <ViberIcon size="16" />
      </a>
    </div>
  )
}

/** Square icon action (phone / favourites), 48 on tablet+desktop, 44 on mobile. */
function IconAction({
  label,
  href = '#',
  size = '48',
  badge = 0,
  children,
}: {
  label: string
  href?: string
  size?: '48' | '44'
  /** Count badge (e.g. wishlist size); hidden when 0. */
  badge?: number
  children: ReactNode
}) {
  return (
    <a
      href={href}
      aria-label={badge > 0 ? `${label} (${badge})` : label}
      className="relative flex shrink-0 items-center justify-center"
      style={{
        width: size === '48' ? 'var(--control-h-48)' : 'var(--control-h-44)',
        height: size === '48' ? 'var(--control-h-48)' : 'var(--control-h-44)',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--color-neutral-100)',
        color: 'var(--color-neutral-900)',
      }}
    >
      {children}
      {badge > 0 ? (
        <span
          aria-hidden="true"
          className="absolute flex items-center justify-center text-11"
          style={{
            top: 'calc(var(--space-4) * -1)',
            right: 'calc(var(--space-4) * -1)',
            minWidth: '1.125rem',
            height: '1.125rem',
            padding: '0 0.3125rem',
            boxSizing: 'border-box',
            borderRadius: 'var(--radius-full)',
            background: 'var(--color-primary)',
            color: 'var(--color-neutral-0)',
            lineHeight: 1,
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {badge}
        </span>
      ) : null}
    </a>
  )
}

/** Count badge for the cart button — dark on the primary cart surface. */
function CartCountBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span
      aria-hidden="true"
      className="absolute flex items-center justify-center text-11"
      style={{
        top: 'calc(var(--space-4) * -1)',
        right: 'calc(var(--space-4) * -1)',
        minWidth: '1.125rem',
        height: '1.125rem',
        padding: '0 0.3125rem',
        boxSizing: 'border-box',
        borderRadius: 'var(--radius-full)',
        background: 'var(--color-neutral-900)',
        color: 'var(--color-neutral-0)',
        lineHeight: 1,
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {count}
    </span>
  )
}

/** Logo → the home page of the current locale (`/` or `/ru`). */
function Logo({ size, href }: { size: 'sm' | 'lg'; href: string }) {
  return (
    <Link
      href={href}
      aria-label="DLSAuto — на головну"
      className="font-sans font-semibold no-underline"
      style={{
        fontSize: size === 'lg' ? 'var(--text-28)' : 'var(--text-20)',
        lineHeight: 1,
        letterSpacing: '-0.02em',
        color: 'var(--color-neutral-900)',
      }}
    >
      DLSAuto
    </Link>
  )
}

function CatalogTrigger({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onClick}
      className="dls-fill flex cursor-pointer items-center font-sans font-semibold"
      style={{
        height: 'var(--control-h-48)',
        padding: '0 var(--space-16)',
        gap: 'var(--space-8)',
        border: 'none',
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--color-primary)',
        color: 'var(--color-neutral-0)',
        fontSize: 'var(--text-16)',
        ['--dls-fill' as string]: 'var(--color-primary-dark)',
      }}
    >
      <CatalogIcon size="20" />
      Каталог
      <ChevronDownIcon
        size="16"
        style={{
          transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          transition: 'transform var(--duration-200) ease',
        }}
      />
    </button>
  )
}

export function Header({
  phone = DEFAULT_PHONE,
  phoneHref = DEFAULT_PHONE_HREF,
  hours = DEFAULT_HOURS,
  telegramHref = '#',
  viberHref = '#',
  locale = 'uk',
  menu = EMPTY_MENU,
  dispatchNote = DEFAULT_DISPATCH_NOTE,
  warrantyHref = '#',
  hasPromo = false,
}: HeaderProps = {}) {
  const { hidden, stuck } = useScrollReveal()
  const [menuOpen, setMenuOpen] = useState(false)
  const [everOpened, setEverOpened] = useState(false)
  // everOpened defers the mega-menu chunk until the first open.
  const toggleMenu = () => {
    setEverOpened(true)
    setMenuOpen((o) => !o)
  }
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const favCount = useWishlistCount()
  const cartCount = useCartCount()
  const prefix = locale === 'uk' ? '' : '/ru'

  const barStyle = {
    background: 'var(--color-neutral-0)',
    // White bar sits over the dark header: rounded top corners show the dark
    // through them (DLSHeaderHero), squared off once pinned to the top (stuck).
    borderRadius: stuck ? '0' : 'var(--radius-sm) var(--radius-sm) 0 0',
    transform: hidden ? 'translateY(-100%)' : 'translateY(0)',
    boxShadow: stuck && !hidden ? 'var(--shadow-md)' : 'none',
    transition:
      'transform var(--duration-300) var(--ease-brand), box-shadow var(--duration-300) var(--ease-brand)',
  }

  return (
    <header className="font-sans" style={{ background: 'var(--color-neutral-950)' }}>
      {/* ---------------------------------------------------- dark top strip */}
      {/* mobile */}
      <div
        className="flex items-center justify-between md:hidden"
        style={{
          padding: '0 var(--space-16)',
          height: 'var(--control-h-48)',
          fontSize: 'var(--text-14)',
          color: 'var(--color-neutral-300)',
        }}
      >
        <span>{hours}</span>
        <a
          href={phoneHref}
          className="flex items-center font-medium no-underline"
          style={{ height: 'var(--control-h-48)', color: 'var(--color-neutral-0)' }}
        >
          {phone}
        </a>
      </div>
      {/* tablet + desktop */}
      <div className="hidden md:block">
        <Container
          className="grid items-center"
          style={{
            height: 'var(--control-h-40)',
            gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)',
            gap: 'var(--space-24)',
            fontSize: 'var(--text-14)',
            color: 'var(--color-neutral-300)',
          }}
        >
          <nav className="hidden wide:flex" style={{ gap: 'var(--space-16)' }}>
            <Link
              href={`${prefix}/about`}
              className="no-underline"
              style={{ color: 'var(--color-neutral-300)' }}
            >
              Про нас
            </Link>
            <a
              href={warrantyHref}
              className="no-underline"
              style={{ color: 'var(--color-neutral-300)' }}
            >
              Гарантія та повернення
            </a>
            <Link
              href={`${prefix}/contacts`}
              className="no-underline"
              style={{ color: 'var(--color-neutral-300)' }}
            >
              Контакти
            </Link>
          </nav>
          {/* centred USP (DLSHeaderHero). Editorial — settings.headerNote (uk
              fallback). The export rotates a second USP; kept to one line pending
              a field + the owner confirming the second claim. */}
          <div
            aria-live="polite"
            className="justify-self-center overflow-hidden whitespace-nowrap text-center"
            style={{ color: 'var(--color-neutral-0)' }}
          >
            {dispatchNote}
          </div>
          <div className="flex items-center justify-self-end" style={{ gap: 'var(--space-16)' }}>
            <span className="hidden wide:inline">{hours}</span>
            <a
              href={phoneHref}
              className="font-medium no-underline"
              style={{ color: 'var(--color-neutral-0)' }}
            >
              {phone}
            </a>
            <SocialLinks
              color="var(--color-neutral-300)"
              telegramHref={telegramHref}
              viberHref={viberHref}
            />
            <LanguageToggle />
          </div>
        </Container>
      </div>

      {/* ------------------------------------------------- white main bar */}
      <div className="sticky top-0 z-[900]">
        <div style={barStyle}>
          {/* mobile main bar */}
          <div
            className="flex items-center md:hidden"
            style={{
              padding: '0 var(--space-16)',
              height: 'var(--space-64)',
              gap: 'var(--space-12)',
            }}
          >
            <button
              type="button"
              aria-label="Меню"
              aria-expanded={menuOpen}
              onClick={toggleMenu}
              className="flex cursor-pointer items-center justify-center"
              style={{
                width: 'var(--control-h-44)',
                height: 'var(--control-h-44)',
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--color-neutral-100)',
                color: 'var(--color-neutral-900)',
              }}
            >
              {menuOpen ? <CloseIcon size="24" /> : <MenuIcon size="24" />}
            </button>
            <Logo size="sm" href={prefix || '/'} />
            <div
              className="flex items-center"
              style={{ gap: 'var(--space-8)', marginLeft: 'auto' }}
            >
              <IconAction label={`Зателефонувати: ${phone}`} href={phoneHref} size="44">
                <PhoneIcon size="24" />
              </IconAction>
              <IconAction label="Обране" href={`${prefix}/favorites`} size="44" badge={favCount}>
                <HeartIcon size="24" />
              </IconAction>
              <button
                type="button"
                onClick={openCart}
                aria-label={cartCount > 0 ? `Кошик (${cartCount})` : 'Кошик'}
                className="relative flex shrink-0 cursor-pointer items-center justify-center"
                style={{
                  width: 'var(--control-h-44)',
                  height: 'var(--control-h-44)',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--color-primary)',
                  color: 'var(--color-neutral-0)',
                }}
              >
                <CartIcon size="24" />
                <CartCountBadge count={cartCount} />
              </button>
            </div>
          </div>

          {/* tablet + desktop main bar */}
          <div className="hidden md:block">
            <Container
              className="flex items-center"
              style={{
                height: 'var(--space-80)',
                gap: 'var(--space-16)',
              }}
            >
              {/* tablet shows a hamburger; desktop shows the Catalog pill */}
              <button
                type="button"
                aria-label="Меню"
                aria-expanded={menuOpen}
                onClick={toggleMenu}
                className="flex cursor-pointer items-center justify-center wide:hidden"
                style={{
                  width: 'var(--control-h-48)',
                  height: 'var(--control-h-48)',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--color-neutral-100)',
                  color: 'var(--color-neutral-900)',
                }}
              >
                {menuOpen ? <CloseIcon size="24" /> : <MenuIcon size="24" />}
              </button>
              <Logo size="lg" href={prefix || '/'} />
              <div className="hidden wide:block">
                <CatalogTrigger open={menuOpen} onClick={toggleMenu} />
              </div>
              <div className="flex min-w-0 flex-1 items-center" style={{ gap: 'var(--space-16)' }}>
                <div className="hidden min-w-0 flex-1 wide:flex">
                  <HeaderSearch locale={locale} />
                </div>
                <div style={{ marginLeft: 'auto' }}>
                  <Button variant="secondary" size="md" onClick={() => undefined}>
                    Замовити дзвінок
                  </Button>
                </div>
                <IconAction label="Обране" href={`${prefix}/favorites`} badge={favCount}>
                  <HeartIcon size="24" />
                </IconAction>
                <button
                  type="button"
                  onClick={openCart}
                  aria-label={cartCount > 0 ? `Кошик (${cartCount})` : 'Кошик'}
                  className="dls-fill relative flex shrink-0 cursor-pointer items-center font-sans font-semibold no-underline"
                  style={{
                    height: 'var(--control-h-48)',
                    padding: '0 var(--space-16)',
                    gap: 'var(--space-8)',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-neutral-0)',
                    fontSize: 'var(--text-16)',
                    ['--dls-fill' as string]: 'var(--color-primary-dark)',
                  }}
                >
                  <CartIcon size="20" />
                  Кошик
                  <CartCountBadge count={cartCount} />
                </button>
              </div>
            </Container>
            {/* tablet search row */}
            <div className="wide:hidden">
              <Container style={{ paddingBottom: 'var(--space-16)' }}>
                <HeaderSearch locale={locale} />
              </Container>
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------- catalog mega-menu (DLSMegaMenu3) */}
      {everOpened ? (
        <MegaMenu
          open={menuOpen}
          onClose={closeMenu}
          data={menu}
          locale={locale}
          hasPromo={hasPromo}
          chrome={{ phone, phoneHref, hours, telegramHref, viberHref }}
        />
      ) : null}
    </header>
  )
}
