'use client'

import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { CloseIcon } from '@/components/ui/icons'
import {
  FormError,
  Honeypot,
  PhoneField,
  TextField,
  isPhoneComplete,
  phoneE164,
} from '@/components/ui/fields'
import { getDictionary } from '@/i18n/dictionaries'
import { submitLead } from '@/lib/leads/actions'
import { trackGenerateLead } from '@/lib/analytics'

/**
 * «Замовити дзвінок» dialog — DLSHeaderHero export (`cb*`): title, lead text,
 * name + phone, primary submit, privacy note; success panel with a check and
 * «Закрити». Opened by the header button (tablet/desktop) and the mobile-menu
 * button (owner 06.12 — the latter is not in the export). Sends a `callback`
 * lead (STAGE_LEADS). Built on the shared fields/Button: the phone is the one
 * PhoneField (mask, «Заповніть це поле» — owner 06.12) instead of the export's
 * own mask and «Вкажіть номер повністю».
 *
 * Layer 1100 (drawers): above the sticky header (900), its dropdowns (950),
 * quick view (960) and toasts (1000), alongside the mobile menu it can be
 * opened from — mounted after it, so it lies on top.
 */
export function CallbackDialog({
  open,
  onClose,
  policyHref,
  hours,
}: {
  open: boolean
  onClose: () => void
  policyHref: string
  /** Working hours from the default pickup point («Пн–Пт 9–18, Сб 9–15»). */
  hours?: string
}) {
  const [shown, setShown] = useState(false)
  const [mobile, setMobile] = useState(false)
  // bumped on every open: remounts the fields so the floating «Ім'я» label resets
  // too (TextField keeps its own `filled` state) — as in the service dialog
  const [round, setRound] = useState(0)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState('')
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sent, setSent] = useState(false)
  const [trap, setTrap] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onResize = () => setMobile(window.innerWidth < 768)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // enter/exit animation — state set inside rAF, never synchronously in the effect
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(open))
    return () => cancelAnimationFrame(id)
  }, [open])

  // a fresh form on every open (the export resets name/phone/sent state)
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => {
      setRound((r) => r + 1)
      setName('')
      setPhone('')
      setPhoneError('')
      setFailed(false)
      setSent(false)
      setTrap('')
    })
    return () => cancelAnimationFrame(id)
  }, [open])

  // body scroll-lock while open; restores what was there (the mobile menu may hold it)
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  // Esc + focus trap + focus back to the opener
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const raf = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const f = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]):not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
      if (!f.length) return
      const first = f[0]
      const last = f[f.length - 1]
      const active = document.activeElement
      if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      } else if (active && !root.contains(active)) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      prev?.focus?.({ preventScroll: true })
    }
  }, [open, onClose])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sending) return
    if (!isPhoneComplete(phone)) {
      setPhoneError(getDictionary('uk').checkout.required)
      return
    }
    setSending(true)
    setFailed(false)
    try {
      const res = await submitLead({
        form: 'header',
        name,
        phone: phoneE164(phone),
        page: window.location.pathname + window.location.search,
        website: trap,
      })
      if (res.ok) {
        if (res.counted !== false) trackGenerateLead('header')
        setSent(true)
      } else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      onClick={onClose}
      role="presentation"
      className="fixed inset-0 z-[1100] box-border flex items-start justify-center overflow-y-auto font-sans"
      style={{
        padding: 'var(--space-16)',
        background: 'var(--color-scrim)',
        opacity: shown ? 1 : 0,
        visibility: shown || open ? 'visible' : 'hidden',
        pointerEvents: shown ? 'auto' : 'none',
        transition: 'opacity var(--duration-300) ease-out',
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        // after sending the title is gone — the thank-you line names the dialog
        aria-labelledby={sent ? 'cb-done' : 'cb-title'}
        onClick={(e) => e.stopPropagation()}
        className="relative box-border w-full"
        style={{
          margin: 'auto 0',
          maxWidth: '30rem',
          padding: mobile ? 'var(--space-24) var(--space-16)' : 'var(--space-40)',
          background: 'var(--color-neutral-white)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
          color: 'var(--color-neutral-900)',
          transform: shown ? 'translateY(0)' : 'translateY(var(--space-16))',
          transition: 'transform var(--duration-300) var(--ease-brand)',
        }}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Закрити"
          className="dls-cb__close absolute flex cursor-pointer items-center justify-center"
          style={{
            top: 'var(--space-16)',
            right: 'var(--space-16)',
            width: 'var(--control-h-40)',
            height: 'var(--control-h-40)',
            padding: 0,
            border: 'none',
            borderRadius: 'var(--radius-full)',
            color: 'var(--color-neutral-900)',
          }}
        >
          {/* export glyph is 18px — off the icon scale, so an explicit rem */}
          <CloseIcon style={{ width: '1.125rem', height: '1.125rem' }} />
        </button>

        {sent ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center text-center"
            style={{ minHeight: '17.5rem', gap: 'var(--space-24)' }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 56 56"
              fill="none"
              style={{ width: '3.5rem', height: '3.5rem', display: 'block' }}
            >
              <circle cx="28" cy="28" r="26" stroke="var(--color-success-open)" strokeWidth="2" />
              <path
                d="M18 28.5l7 7 13-14"
                stroke="var(--color-success-open)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <p
              id="cb-done"
              className="font-semibold"
              style={{
                margin: 0,
                maxWidth: '20rem',
                fontSize: 'var(--text-20)',
                lineHeight: 1.4,
                textWrap: 'balance',
              }}
            >
              {/* The export hard-codes «Пн–Сб 9:00–18:00»; the real hours come from
                  the pickup-point schedule, as in the header. */}
              Дякуємо! Передзвонимо в робочий час{hours ? `, ${hours}` : ''}
            </p>
            <Button variant="secondary" size="md" onClick={onClose}>
              Закрити
            </Button>
          </div>
        ) : (
          <>
            <h2
              id="cb-title"
              className="font-semibold"
              style={{
                margin: 0,
                paddingRight: 'var(--space-48)',
                fontSize: mobile ? 'var(--text-28)' : 'var(--text-32)',
                lineHeight: 1.15,
                letterSpacing: '-0.02em',
              }}
            >
              Замовити дзвінок
            </h2>
            <p
              style={{
                margin: 'var(--space-12) 0 0',
                fontSize: 'var(--text-16)',
                lineHeight: 1.5,
                color: 'var(--color-neutral-600)',
                textWrap: 'pretty',
              }}
            >
              Залиште контакти — передзвонимо, допоможемо підібрати деталь і перевіримо, чи підійде
              на ваше авто.
            </p>
            <form
              key={round}
              noValidate
              onSubmit={onSubmit}
              className="flex flex-col"
              style={{ marginTop: 'var(--space-24)', gap: 'var(--space-16)' }}
            >
              <TextField
                label="Ім'я"
                autoComplete="given-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <PhoneField
                label="Телефон"
                required
                value={phone}
                error={phoneError || undefined}
                onValueChange={(v) => {
                  setPhone(v)
                  setPhoneError('')
                }}
              />
              <Honeypot value={trap} onChange={setTrap} />
              <div style={{ marginTop: 'var(--space-8)' }}>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  fullWidth
                  forceState={sending ? 'disabled' : undefined}
                  aria-busy={sending || undefined}
                >
                  Замовити дзвінок
                </Button>
                {failed ? <FormError>{getDictionary('uk').leads.error}</FormError> : null}
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: 'var(--text-13)',
                  lineHeight: 'var(--text-18)',
                  color: 'var(--color-neutral-600)',
                  textWrap: 'pretty',
                }}
              >
                Натискаючи кнопку, ви погоджуєтесь з{' '}
                <a href={policyHref} className="dls-cb__policy">
                  політикою конфіденційності
                </a>
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
