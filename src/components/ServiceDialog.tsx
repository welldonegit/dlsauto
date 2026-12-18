'use client'

import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { CloseIcon } from '@/components/ui/icons'
import {
  FormError,
  Honeypot,
  PhoneField,
  TextArea,
  TextField,
  isPhoneComplete,
  phoneE164,
} from '@/components/ui/fields'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { submitLead } from '@/lib/leads/actions'
import { trackGenerateLead } from '@/lib/analytics'
import type { ServiceVariant } from '@/lib/service-dialog'

/**
 * Service lead dialog (STAGE_SERVICE_DIALOGS, owner 07.12) — the «Замовити
 * дзвінок» dialog (CallbackDialog) shell, one component for four variants:
 *   sto       «Запис на СТО»               — name, phone*, car, «Що потрібно зробити»
 *   fuel      «Ремонт паливної апаратури»  — name, phone*, car, «Що турбує»
 *   buyout    «Викуп авто на розбірку»     — name, phone*, car*, «Стан авто»
 *   car-order «Пригін авто під замовлення» — name, phone*, «Яке авто шукаєте»*, «Бюджет»
 * The variant is the lead form name; the server picks the lead type
 * (lib/leads/validate). Same shell, fields (48), button, sending state, success,
 * `leads.error`, bot trap and PhoneField as the callback dialog; texts from the
 * `serviceLead` dictionary. Opened via `openServiceDialog(variant)` (banner of
 * «Гарячі пропозиції», footer СТО strip). Layer 1100 — as the callback dialog.
 */

type Fields = {
  title: string
  lead: string
  submit: string
  car?: { label: string; required: boolean }
  comment?: string
  budget?: string
}

function fieldsFor(variant: ServiceVariant, locale: Locale): Fields {
  const t = getDictionary(locale).serviceLead
  switch (variant) {
    case 'sto':
      return { ...t.sto, car: { label: t.car, required: false } }
    case 'fuel':
      return { ...t.fuel, submit: t.send, car: { label: t.car, required: false } }
    case 'buyout':
      return { ...t.buyout, submit: t.send, car: { label: t.car, required: true } }
    case 'car-order':
      return {
        title: t.carOrder.title,
        lead: t.carOrder.lead,
        submit: t.send,
        car: { label: t.carOrder.car, required: true },
        budget: t.carOrder.budget,
      }
  }
}

export function ServiceDialog({
  variant,
  open,
  onClose,
  locale,
  policyHref,
  hours,
}: {
  variant: ServiceVariant
  open: boolean
  onClose: () => void
  locale: Locale
  policyHref: string
  /** Working hours from the default pickup point («Пн–Пт 9–18, Сб 9–15»). */
  hours?: string
}) {
  const dict = getDictionary(locale)
  const t = dict.serviceLead
  const f = fieldsFor(variant, locale)
  const [shown, setShown] = useState(false)
  const [mobile, setMobile] = useState(false)
  // bumped on every open: remounts the fields so their floating labels reset too
  const [round, setRound] = useState(0)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState('')
  const [car, setCar] = useState('')
  const [carError, setCarError] = useState('')
  const [comment, setComment] = useState('')
  const [budget, setBudget] = useState('')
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

  // a fresh form on every open (as the callback dialog)
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => {
      setRound((r) => r + 1)
      setName('')
      setPhone('')
      setPhoneError('')
      setCar('')
      setCarError('')
      setComment('')
      setBudget('')
      setFailed(false)
      setSent(false)
      setTrap('')
    })
    return () => cancelAnimationFrame(id)
  }, [open, variant])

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
      const els = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]):not([tabindex="-1"]),textarea:not([disabled])',
        ),
      ).filter((el) => el.offsetParent !== null)
      if (!els.length) return
      const first = els[0]
      const last = els[els.length - 1]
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
    const phoneOk = isPhoneComplete(phone)
    const carOk = !f.car?.required || car.trim() !== ''
    if (!phoneOk) setPhoneError(dict.checkout.required)
    if (!carOk) setCarError(dict.checkout.required)
    if (!phoneOk || !carOk) return
    setSending(true)
    setFailed(false)
    try {
      const res = await submitLead({
        form: variant,
        name,
        phone: phoneE164(phone),
        car: f.car ? car : undefined,
        comment: f.comment ? comment : undefined,
        budget: f.budget ? budget : undefined,
        page: window.location.pathname + window.location.search,
        website: trap,
      })
      if (res.ok) {
        if (res.counted !== false) trackGenerateLead(variant)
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
        aria-labelledby={sent ? 'sd-done' : 'sd-title'}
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
          aria-label={t.close}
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
              id="sd-done"
              className="font-semibold"
              style={{
                margin: 0,
                maxWidth: '20rem',
                fontSize: 'var(--text-20)',
                lineHeight: 1.4,
                textWrap: 'balance',
              }}
            >
              {/* the callback dialog's success line, hours from the pickup point */}
              {t.done}
              {hours ? `, ${hours}` : ''}
            </p>
            <Button variant="secondary" size="md" onClick={onClose}>
              {t.close}
            </Button>
          </div>
        ) : (
          <>
            <h2
              id="sd-title"
              className="font-semibold"
              style={{
                margin: 0,
                paddingRight: 'var(--space-48)',
                fontSize: mobile ? 'var(--text-28)' : 'var(--text-32)',
                lineHeight: 1.15,
                letterSpacing: '-0.02em',
              }}
            >
              {f.title}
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
              {f.lead}
            </p>
            <form
              key={round}
              noValidate
              onSubmit={onSubmit}
              className="flex flex-col"
              style={{ marginTop: 'var(--space-24)', gap: 'var(--space-16)' }}
            >
              <TextField
                label={t.name}
                autoComplete="given-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <PhoneField
                label={t.phone}
                required
                value={phone}
                error={phoneError || undefined}
                onValueChange={(v) => {
                  setPhone(v)
                  setPhoneError('')
                }}
              />
              {f.car ? (
                <TextField
                  label={f.car.label}
                  required={f.car.required}
                  maxLength={200}
                  value={car}
                  error={carError || undefined}
                  onChange={(e) => {
                    setCar(e.target.value)
                    setCarError('')
                  }}
                />
              ) : null}
              {f.comment ? (
                <TextArea
                  label={f.comment}
                  maxLength={1000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              ) : null}
              {f.budget ? (
                <TextField
                  label={f.budget}
                  maxLength={100}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              ) : null}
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
                  {f.submit}
                </Button>
                {failed ? <FormError>{dict.leads.error}</FormError> : null}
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
                {t.policy}{' '}
                <a href={policyHref} className="dls-cb__policy">
                  {t.policyLink}
                </a>
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
