'use client'

import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { CheckIcon } from '@/components/ui/icons'
import {
  FormError,
  Honeypot,
  PhoneField,
  TextArea,
  TextField,
  isPhoneComplete,
  phoneE164,
} from '@/components/ui/fields'
import type { Dictionary } from '@/i18n/dictionaries'
import { submitLead } from '@/lib/leads/actions'

/**
 * «Відгукнутись на вакансію» (STAGE_VACANCIES) — the export's form: «Ім’я*»,
 * «Телефон*», «Розкажіть про себе»; no CV upload. Sends a `vacancy` lead through
 * `submitLead` with the vacancy slug (the server looks the title up). Field
 * errors and success — as in the export; sending (button disabled) and failure
 * (`leads.error` under the button) — as «Запитати про деталь». Shared fields,
 * 48 high; bot trap — `Honeypot`.
 */
export function VacancyForm({
  vacancy,
  policyHref,
  t,
  errorText,
}: {
  vacancy: string
  policyHref: string
  t: Dictionary['vacancies']
  errorText: string
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [about, setAbout] = useState('')
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({})
  const [trap, setTrap] = useState('')
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sent, setSent] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sending) return
    const next: { name?: string; phone?: string } = {}
    if (!name.trim()) next.name = t.nameError
    if (!isPhoneComplete(phone)) next.phone = t.phoneError
    setErrors(next)
    if (next.name || next.phone) return
    setSending(true)
    setFailed(false)
    try {
      const res = await submitLead({
        form: 'vacancy',
        vacancy,
        name,
        phone: phoneE164(phone),
        comment: about,
        page: window.location.pathname,
        website: trap,
      })
      if (!res.ok) {
        setFailed(true)
        return
      }
    } catch {
      setFailed(true)
      return
    } finally {
      setSending(false)
    }
    setSent(true)
  }

  const cardStyle = {
    boxSizing: 'border-box' as const,
    background: 'var(--color-neutral-white)',
    border: 'var(--border-hairline) solid var(--color-neutral-200)',
    borderRadius: 'var(--radius-lg)',
  }

  return (
    <div
      className="min-w-0 p-[var(--space-16)] md:p-[var(--space-24)] lg:p-[var(--space-32)]"
      style={cardStyle}
    >
      {sent ? (
        <div
          role="status"
          className="flex flex-col items-center justify-center text-center"
          style={{ minHeight: 'var(--space-320)', gap: 'var(--space-24)' }}
        >
          <span
            className="flex items-center justify-center"
            style={{
              width: 'var(--icon-40)',
              height: 'var(--icon-40)',
              borderRadius: 'var(--radius-full)',
              border: 'var(--border-thick) solid var(--color-success)',
              color: 'var(--color-success)',
            }}
          >
            <CheckIcon size="24" />
          </span>
          <p
            className="font-semibold"
            style={{
              margin: 0,
              maxWidth: '45ch',
              fontSize: 'var(--text-20)',
              color: 'var(--color-neutral-900)',
              textWrap: 'balance',
            }}
          >
            {t.done}
          </p>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={onSubmit}
          className="flex flex-col"
          style={{ gap: 'var(--space-16)' }}
        >
          <TextField
            label={t.name}
            required
            autoComplete="name"
            error={errors.name}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setErrors((x) => ({ ...x, name: undefined }))
            }}
          />
          <PhoneField
            label={t.phone}
            required
            value={phone}
            error={errors.phone}
            onValueChange={(v) => {
              setPhone(v)
              setErrors((x) => ({ ...x, phone: undefined }))
            }}
          />
          <TextArea
            label={t.about}
            rows={5}
            value={about}
            placeholder={t.aboutHint}
            onChange={(e) => setAbout(e.target.value)}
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
              {t.send}
            </Button>
            {failed ? <FormError>{errorText}</FormError> : null}
          </div>
          <p
            className="text-center"
            style={{
              margin: 0,
              fontSize: 'var(--text-13)',
              color: 'var(--color-neutral-600)',
              textWrap: 'pretty',
            }}
          >
            {t.policy}{' '}
            <a
              href={policyHref}
              style={{
                color: 'var(--color-neutral-900)',
                textDecoration: 'underline',
                textUnderlineOffset: 'var(--space-4)',
              }}
            >
              {t.policyLink}
            </a>
          </p>
        </form>
      )}
    </div>
  )
}
