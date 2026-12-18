'use client'

import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Toast } from '@/components/ui/Toast'
import { CameraIcon, CheckIcon, CloseIcon } from '@/components/ui/icons'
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
import { LEAD_PHOTO_MAX, LEAD_PHOTO_MAX_BYTES, sniffImageType } from '@/lib/leads/photos'

/**
 * «Запитати про деталь» — client form from the Контакти export (car optional,
 * what required, phone required, up to 3 JPG/PNG/WEBP photos ≤10 MB —
 * STAGE_FORMS_24B). Validates on the client and sends an `ask-about-part` lead
 * (STAGE_LEADS) — `form` says where it sits («Контакти» or the empty search
 * result, which also passes the query). Photos: the type is checked by the
 * file's first bytes when added; on submit each is uploaded to `POST
 * /api/lead-photo` with this form session's random token, then the lead names
 * their ids (the server re-checks everything). An upload error shows under the
 * photo field and the lead is not sent. While sending the button is disabled;
 * a failure shows the shared lead error under it; success shows the panel plus
 * a toast.
 */

type Photo = { id: string; name: string; url: string; file: File; serverId?: number }

const MAX_PHOTOS = LEAD_PHOTO_MAX
const MAX_BYTES = LEAD_PHOTO_MAX_BYTES
const t = getDictionary('uk').leads
const withName = (msg: string, name: string) => msg.replace('{name}', name)

const newToken = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : ''

/** Upload one photo → its `lead-photos` id, or an error code. */
async function uploadPhoto(
  file: File,
  token: string,
  website: string,
): Promise<{ ok: true; id: number | null } | { ok: false; error: string }> {
  const body = new FormData()
  body.set('file', file)
  body.set('token', token)
  body.set('website', website)
  try {
    const res = await fetch('/api/lead-photo', { method: 'POST', body })
    return (await res.json()) as { ok: true; id: number | null } | { ok: false; error: string }
  } catch {
    return { ok: false, error: 'server' }
  }
}

export function ContactForm({
  defaultWhat = '',
  form = 'contacts',
  query,
}: { defaultWhat?: string; form?: 'contacts' | 'search'; query?: string } = {}) {
  const [car, setCar] = useState('')
  const [what, setWhat] = useState(defaultWhat)
  const [phone, setPhone] = useState('')
  const [errors, setErrors] = useState<{ what?: string; phone?: string }>({})
  const [photos, setPhotos] = useState<Photo[]>([])
  const [fileError, setFileError] = useState('')
  const [drag, setDrag] = useState(false)
  const [sent, setSent] = useState(false)
  const [toastOpen, setToastOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [trap, setTrap] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Form session token for the photo uploads (new after «Надіслати ще одне»).
  const token = useRef('')

  useEffect(
    () => () => {
      photos.forEach((p) => URL.revokeObjectURL(p.url))
      if (toastTimer.current) clearTimeout(toastTimer.current)
    },
    [photos],
  )

  async function addFiles(list: FileList | null) {
    const files = Array.from(list ?? [])
    setDrag(false)
    // Type by content (first bytes), not by name or the browser's MIME type.
    const errors: string[] = []
    const ok: File[] = []
    for (const f of files) {
      if (f.size > MAX_BYTES) {
        errors.push(withName(t.photoSize, f.name))
        continue
      }
      const head = new Uint8Array(await f.slice(0, 16).arrayBuffer())
      if (!sniffImageType(head)) {
        errors.push(withName(t.photoType, f.name))
        continue
      }
      ok.push(f)
    }
    const room = Math.max(0, MAX_PHOTOS - photos.length)
    if (ok.length > room) errors.push(t.photoCount)
    const add = ok.slice(0, room).map((f) => ({
      id: `${f.name}-${f.size}-${f.lastModified}`,
      name: f.name,
      url: URL.createObjectURL(f),
      file: f,
    }))
    setPhotos((prev) => [...prev, ...add])
    setFileError(errors.join('. '))
  }

  function removePhoto(id: string) {
    setPhotos((prev) => {
      const p = prev.find((x) => x.id === id)
      if (p) URL.revokeObjectURL(p.url)
      return prev.filter((x) => x.id !== id)
    })
    setFileError('')
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sending) return
    const next: { what?: string; phone?: string } = {}
    if (!what.trim()) next.what = 'Заповніть це поле'
    // Checkout rule and text (shared PhoneField, owner 06.12).
    if (!isPhoneComplete(phone)) next.phone = getDictionary('uk').checkout.required
    setErrors(next)
    if (next.what || next.phone) return
    setSending(true)
    setFailed(false)
    setFileError('')
    try {
      // Photos first: one request per file; already uploaded ones (a retry) are
      // not sent again. Any failure stops here, the error sits under the field.
      if (photos.length && !token.current) token.current = newToken()
      const ids: number[] = []
      for (const p of photos) {
        if (p.serverId) {
          ids.push(p.serverId)
          continue
        }
        const up = await uploadPhoto(p.file, token.current, trap)
        if (!up.ok) {
          setFileError(
            up.error === 'type'
              ? withName(t.photoType, p.name)
              : up.error === 'size'
                ? withName(t.photoSize, p.name)
                : up.error === 'count'
                  ? t.photoCount
                  : t.photoFailed,
          )
          return
        }
        if (up.id) {
          const serverId = up.id
          ids.push(serverId)
          setPhotos((prev) => prev.map((x) => (x.id === p.id ? { ...x, serverId } : x)))
        }
      }
      const res = await submitLead({
        form,
        car,
        what,
        query,
        phone: phoneE164(phone),
        page: window.location.pathname + window.location.search,
        website: trap,
        ...(ids.length ? { photos: ids, photoToken: token.current } : {}),
      })
      if (!res.ok) {
        setFailed(true)
        return
      }
      if (res.counted !== false) trackGenerateLead(form)
    } catch {
      setFailed(true)
      return
    } finally {
      setSending(false)
    }
    setSent(true)
    setToastOpen(true)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastOpen(false), 4000)
  }

  function reset() {
    photos.forEach((p) => URL.revokeObjectURL(p.url))
    token.current = ''
    setCar('')
    setWhat('')
    setPhone('')
    setErrors({})
    setPhotos([])
    setFileError('')
    setFailed(false)
    setSent(false)
  }

  const cardStyle = {
    boxSizing: 'border-box' as const,
    background: 'var(--color-neutral-white)',
    border: 'var(--border-hairline) solid var(--color-neutral-200)',
    borderRadius: 'var(--radius-lg)',
  }

  if (sent) {
    return (
      <>
        <div
          className="p-[var(--space-16)] md:p-[var(--space-24)] wide:p-[var(--space-32)]"
          style={cardStyle}
        >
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
              }}
            >
              Отримали. Відповімо протягом 15 хвилин у робочий час
            </p>
            <Button variant="secondary" size="md" onClick={reset}>
              Надіслати ще одне
            </Button>
          </div>
        </div>
        <Toast
          open={toastOpen}
          title="Заявку надіслано"
          description="Відповімо протягом 15 хвилин у робочий час"
          onClose={() => setToastOpen(false)}
        />
      </>
    )
  }

  return (
    <div
      className="p-[var(--space-16)] md:p-[var(--space-24)] wide:p-[var(--space-32)]"
      style={cardStyle}
    >
      <form
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col"
        style={{ gap: 'var(--space-16)' }}
      >
        <TextField
          label="Марка і модель авто"
          value={car}
          onChange={(e) => setCar(e.target.value)}
          placeholder="Наприклад, Ford Ranger 2009"
        />
        <TextField
          label="Що шукаєте"
          required
          error={errors.what}
          value={what}
          onChange={(e) => {
            setWhat(e.target.value)
            setErrors((x) => ({ ...x, what: undefined }))
          }}
          placeholder="Наприклад, фара ліва або OEM-номер"
        />
        <PhoneField
          required
          value={phone}
          error={errors.phone}
          onValueChange={(v) => {
            setPhone(v)
            setErrors((x) => ({ ...x, phone: undefined }))
          }}
        />

        {/* photo upload */}
        <div className="flex flex-col" style={{ gap: 'var(--space-12)' }}>
          {photos.length < MAX_PHOTOS ? (
            <label
              onDragOver={(e) => {
                e.preventDefault()
                if (!drag) setDrag(true)
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault()
                void addFiles(e.dataTransfer.files)
              }}
              className="flex cursor-pointer flex-col items-center justify-center text-center"
              style={{
                gap: 'var(--space-8)',
                padding: 'var(--space-24) var(--space-16)',
                boxSizing: 'border-box',
                border: `var(--border-hairline) dashed ${drag ? 'var(--color-neutral-900)' : 'var(--color-neutral-300)'}`,
                borderRadius: 'var(--radius-sm)',
                background: drag ? 'var(--color-neutral-100)' : 'var(--color-neutral-0)',
                transition:
                  'background var(--duration-150) var(--ease-brand), border-color var(--duration-150) var(--ease-brand)',
              }}
            >
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const list = e.target.files
                  void addFiles(list).then(() => {
                    e.target.value = ''
                  })
                }}
                className="sr-only"
              />
              <span style={{ color: 'var(--color-neutral-600)' }}>
                <CameraIcon size="32" />
              </span>
              <span
                className="font-semibold"
                style={{ fontSize: 'var(--text-16)', color: 'var(--color-neutral-900)' }}
              >
                Додайте фото деталі або номера
              </span>
              <span style={{ fontSize: 'var(--text-13)', color: 'var(--color-neutral-600)' }}>
                {t.photoHint}
              </span>
            </label>
          ) : null}

          {photos.length > 0 ? (
            <div className="flex flex-wrap" style={{ gap: 'var(--space-8)' }}>
              {photos.map((p) => (
                <div
                  key={p.id}
                  className="relative overflow-hidden"
                  style={{
                    width: 'var(--space-80)',
                    height: 'var(--space-80)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--color-neutral-200)',
                  }}
                >
                  {/* object-URL preview — plain img is correct for a transient blob */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.url}
                    alt={p.name}
                    className="block h-full w-full"
                    style={{ objectFit: 'cover' }}
                  />
                  <button
                    type="button"
                    onClick={() => removePhoto(p.id)}
                    aria-label="Видалити фото"
                    className="absolute flex cursor-pointer items-center justify-center"
                    style={{
                      top: 'var(--space-4)',
                      right: 'var(--space-4)',
                      width: 'var(--icon-24)',
                      height: 'var(--icon-24)',
                      padding: 0,
                      border: 'none',
                      borderRadius: 'var(--radius-full)',
                      background: 'var(--color-scrim)',
                      color: 'var(--color-neutral-0)',
                    }}
                  >
                    <CloseIcon size="16" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {fileError ? (
            <p style={{ margin: 0, fontSize: 'var(--text-13)', color: 'var(--color-primary)' }}>
              {fileError}
            </p>
          ) : null}
        </div>

        <Honeypot value={trap} onChange={setTrap} />
        <div>
          <Button
            type="submit"
            variant="primary"
            size="md"
            fullWidth
            forceState={sending ? 'disabled' : undefined}
            aria-busy={sending || undefined}
          >
            Надіслати
          </Button>
          {failed ? <FormError>{getDictionary('uk').leads.error}</FormError> : null}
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
          Натискаючи, ви погоджуєтесь з{' '}
          <a
            href="#"
            style={{
              color: 'var(--color-neutral-900)',
              textDecoration: 'underline',
              textUnderlineOffset: 'var(--space-4)',
            }}
          >
            політикою конфіденційності
          </a>
        </p>
      </form>
    </div>
  )
}
