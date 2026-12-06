'use client'

import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { CheckIcon } from '@/components/ui/icons'
import { PhoneField, isPhoneComplete, maskPhone } from '@/components/ui/fields'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * Footer "Замовити дзвінок" — the same call-back action as in the header.
 * Client-side phone validation; submits to a stub for now (stage 1).
 */
export function FooterCallback() {
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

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
      onSubmit={(e) => {
        e.preventDefault()
        if (!isPhoneComplete(phone)) {
          setError(getDictionary('uk').checkout.required)
          return
        }
        setSent(true)
      }}
      className="flex flex-col"
      style={{ gap: 'var(--space-16)' }}
    >
      {/* The shared PhoneField (owner 06.12): checkout mask, validation and
          error look; no label here (mask placeholder) and 56 high, as before.
          flex-1 only in the row layout: in the mobile column its 0 basis
          overrode the height and collapsed the field to its text line. */}
      <div className="flex flex-col md:flex-row md:items-start" style={{ gap: 'var(--space-8)' }}>
        <PhoneField
          label="Номер телефону"
          labelMode="none"
          size="56"
          className="min-w-0 md:flex-1"
          error={error || undefined}
          value={phone}
          onValueChange={(digits) => {
            setPhone(digits)
            setError('')
          }}
        />
        {/* 56 = the form-field height of the other forms («Контакти», checkout CTA);
            owner 05.12, export has 48. */}
        <Button type="submit" variant="primary" size="lg">
          Замовити дзвінок
        </Button>
      </div>
      {/* The export's «Дзвонимо лише…» note under the form was removed (owner
          06.12). Deviation from the export (DLSFooter). */}
    </form>
  )
}
