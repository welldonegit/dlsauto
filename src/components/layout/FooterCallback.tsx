'use client'

import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { CheckIcon } from '@/components/ui/icons'
import {
  FormError,
  Honeypot,
  PhoneField,
  isPhoneComplete,
  maskPhone,
  phoneE164,
} from '@/components/ui/fields'
import { getDictionary } from '@/i18n/dictionaries'
import { submitLead } from '@/lib/leads/actions'
import { trackGenerateLead } from '@/lib/analytics'

/**
 * Footer "Замовити дзвінок" — the same call-back action as in the header.
 * Client-side phone validation; sends a `callback` lead (STAGE_LEADS). While
 * sending the button is disabled (a second click sends nothing); a failure
 * shows the shared lead error under the form.
 */
export function FooterCallback() {
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [trap, setTrap] = useState('')

  if (sent) {
    return (
      <p
        role="status"
        className="flex items-center font-sans"
        style={{
          margin: 0,
          gap: 'var(--space-8)',
          fontSize: 'var(--text-16)',
          color: 'var(--color-neutral-900)',
        }}
      >
        <span style={{ color: 'var(--color-success)' }}>
          <CheckIcon size="20" />
        </span>
        Дякуємо! Передзвонимо на {maskPhone(phone)} протягом 15 хвилин у робочий час.
      </p>
    )
  }

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (sending) return
        if (!isPhoneComplete(phone)) {
          setError(getDictionary('uk').checkout.required)
          return
        }
        setSending(true)
        setFailed(false)
        try {
          const res = await submitLead({
            form: 'footer',
            phone: phoneE164(phone),
            page: window.location.pathname,
            website: trap,
          })
          if (res.ok) {
            if (res.counted !== false) trackGenerateLead('footer')
            setSent(true)
          } else setFailed(true)
        } catch {
          setFailed(true)
        } finally {
          setSending(false)
        }
      }}
      className="flex flex-col"
      style={{ gap: 'var(--space-16)' }}
    >
      {/* The shared PhoneField (owner 06.12): checkout mask, validation and
          error look, and — like the checkout — the floating «Телефон» label
          from the dictionary (owner 06.12, batch 4; was the bare mask). 48 high
          like every form (owner 06.12, batch 4 — the export's height).
          flex-1 only in the row layout: in the mobile column its 0 basis
          overrode the height and collapsed the field to its text line. */}
      <div className="flex flex-col md:flex-row md:items-start" style={{ gap: 'var(--space-8)' }}>
        <PhoneField
          label={getDictionary('uk').checkout.phone}
          className="min-w-0 md:flex-1"
          error={error || undefined}
          value={phone}
          onValueChange={(digits) => {
            setPhone(digits)
            setError('')
          }}
        />
        {/* 48 = the field height, as in every form (owner 06.12, batch 4). */}
        <Button
          type="submit"
          variant="primary"
          size="md"
          forceState={sending ? 'disabled' : undefined}
          aria-busy={sending || undefined}
        >
          Замовити дзвінок
        </Button>
      </div>
      <Honeypot value={trap} onChange={setTrap} />
      {failed ? <FormError>{getDictionary('uk').leads.error}</FormError> : null}
      {/* The export's «Дзвонимо лише…» note under the form was removed (owner
          06.12). Deviation from the export (DLSFooter). */}
    </form>
  )
}
