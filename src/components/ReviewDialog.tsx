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
import { StarRatingInput } from '@/components/ui/StarRatingInput'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { submitReview } from '@/lib/reviews/actions'

/**
 * «Залишити відгук» dialog (STAGE_FORMS_24B, owner 10.12) — the «Замовити
 * дзвінок» dialog shell (as the service dialogs): same overlay, card, close
 * button, fields (48), button, sending state, success panel, bot trap and
 * PhoneField. Fields: ім'я*, оцінка* (StarRatingInput, 1–5), текст* (≤ 1000),
 * телефон — optional, never published. On the product page the review is tied
 * to the product (`productId`). Sends via `submitReview`; the review is created
 * unpublished and appears only after moderation. Texts — the `reviews`
 * dictionary (uk/ru). Layer 1100 — as the callback dialog.
 */
export function ReviewDialog({
  productId,
  open,
  onClose,
  locale,
  policyHref,
}: {
  productId?: number
  open: boolean
  onClose: () => void
  locale: Locale
  policyHref: string
}) {
  const dict = getDictionary(locale)
  const t = dict.reviews
  const s = dict.serviceLead
  const [shown, setShown] = useState(false)
  const [mobile, setMobile] = useState(false)
  // bumped on every open: remounts the fields so their floating labels reset too
  const [round, setRound] = useState(0)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [rating, setRating] = useState(0)
  const [ratingError, setRatingError] = useState('')
  const [text, setText] = useState('')
  const [textError, setTextError] = useState('')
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

  // a fresh form on every open (as the callback dialog)
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => {
      setRound((r) => r + 1)
      setName('')
      setNameError('')
      setRating(0)
      setRatingError('')
      setText('')
      setTextError('')
      setPhone('')
      setPhoneError('')
      setFailed(false)
      setSent(false)
      setTrap('')
    })
    return () => cancelAnimationFrame(id)
  }, [open, productId])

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
    const nameOk = name.trim() !== ''
    const ratingOk = rating >= 1 && rating <= 5
    const textOk = text.trim() !== ''
    // Optional, but a started number must be complete.
    const phoneOk = phone === '' || isPhoneComplete(phone)
    if (!nameOk) setNameError(dict.checkout.required)
    if (!ratingOk) setRatingError(t.ratingRequired)
    if (!textOk) setTextError(dict.checkout.required)
    if (!phoneOk) setPhoneError(t.phoneIncomplete)
    if (!nameOk || !ratingOk || !textOk || !phoneOk) return
    setSending(true)
    setFailed(false)
    try {
      const res = await submitReview({
        author: name,
        rating,
        text,
        phone: phone ? phoneE164(phone) : undefined,
        productId,
        page: window.location.pathname + window.location.search,
        website: trap,
      })
      if (res.ok) setSent(true)
      else setFailed(true)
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
        aria-labelledby={sent ? 'rv-done' : 'rv-title'}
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
          aria-label={s.close}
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
              id="rv-done"
              className="font-semibold"
              style={{
                margin: 0,
                maxWidth: '20rem',
                fontSize: 'var(--text-20)',
                lineHeight: 1.4,
                textWrap: 'balance',
              }}
            >
              {t.done}
            </p>
            <Button variant="secondary" size="md" onClick={onClose}>
              {s.close}
            </Button>
          </div>
        ) : (
          <>
            <h2
              id="rv-title"
              className="font-semibold"
              style={{
                margin: 0,
                paddingRight: 'var(--space-48)',
                fontSize: mobile ? 'var(--text-28)' : 'var(--text-32)',
                lineHeight: 1.15,
                letterSpacing: '-0.02em',
              }}
            >
              {t.title}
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
              {t.lead}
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
                required
                autoComplete="given-name"
                maxLength={100}
                value={name}
                error={nameError || undefined}
                onChange={(e) => {
                  setName(e.target.value)
                  setNameError('')
                }}
              />
              <StarRatingInput
                label={t.rating}
                starLabel={t.star}
                required
                value={rating}
                error={ratingError || undefined}
                onChange={(n) => {
                  setRating(n)
                  setRatingError('')
                }}
              />
              <TextArea
                label={t.text}
                required
                maxLength={1000}
                value={text}
                error={textError || undefined}
                onChange={(e) => {
                  setText(e.target.value)
                  setTextError('')
                }}
              />
              <PhoneField
                label={t.phone}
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
                  {t.submit}
                </Button>
                {failed ? <FormError>{t.error}</FormError> : null}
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
                {s.policy}{' '}
                <a href={policyHref} className="dls-cb__policy">
                  {s.policyLink}
                </a>
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
