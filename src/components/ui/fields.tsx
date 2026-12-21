'use client'

import {
  useId,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'

import { CheckIcon, ChevronDownIcon } from './icons'
import { useDictionary } from '@/i18n/useLocale'

/**
 * Form controls. Floating-label fields (label rises on focus / when filled),
 * one control height (48 — every form, owner 06.12), shared error styling. Error state uses primary red
 * to match the Контакти export 1:1. Interactive → client components.
 */

/**
 * Field geometry per control height. 48 — every form (owner 06.12, batch 4:
 * checkout, footer, «Контакти», «Замовити дзвінок», empty search); its values
 * are the checkout field's (.dls-co__inputBox / __label / __input), the
 * reference. 56 — the former form height, kept as an option.
 */
const FIELD_GEOMETRY = {
  '48': {
    labelTop: '0.875rem',
    labelUp: '0.375rem',
    padTop: '1.125rem',
    lineHeight: 'var(--text-20)',
  },
  '56': {
    labelTop: 'var(--space-16)',
    labelUp: 'var(--space-8)',
    padTop: 'var(--space-24)',
    lineHeight: 'var(--text-16--line-height)',
  },
} as const
type FieldSize = keyof typeof FIELD_GEOMETRY

type FieldState = { focused: boolean; filled: boolean; error?: string }

function fieldBorder(s: FieldState): string {
  if (s.error) return 'var(--color-primary)'
  if (s.focused) return 'var(--color-neutral-900)'
  return 'transparent'
}

function labelStyle(up: boolean) {
  return {
    position: 'absolute' as const,
    left: 'var(--space-16)',
    top: up ? 'var(--space-8)' : 'var(--space-16)',
    fontSize: up ? 'var(--text-12)' : 'var(--text-16)',
    lineHeight: 1.2,
    color: 'var(--color-neutral-500)',
    pointerEvents: 'none' as const,
    transition: `top var(--duration-150) var(--ease-brand), font-size var(--duration-150) var(--ease-brand)`,
  }
}

const shellStyle = (s: FieldState) => ({
  position: 'relative' as const,
  boxSizing: 'border-box' as const,
  border: `var(--border-hairline) solid ${fieldBorder(s)}`,
  borderRadius: 'var(--radius-sm)',
  background: 'var(--color-neutral-100)',
  transition: `border-color var(--duration-150) var(--ease-brand)`,
})

const controlStyle = {
  width: '100%',
  height: '100%',
  boxSizing: 'border-box' as const,
  padding: 'var(--space-24) var(--space-16) var(--space-4)',
  border: 'none',
  outline: 'none',
  background: 'transparent',
  fontFamily: 'inherit',
  fontSize: 'var(--text-16)',
  lineHeight: 'var(--text-16--line-height)',
  color: 'var(--color-neutral-900)',
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p
      style={{
        margin: 'var(--space-4) 0 0',
        fontSize: 'var(--text-13)',
        lineHeight: 'var(--text-13--line-height)',
        color: 'var(--color-primary)',
      }}
    >
      {children}
    </p>
  )
}

export type TextFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'style' | 'className' | 'size'
> & {
  label: string
  error?: string
  /** Control height; 48 in every form (owner 06.12). */
  size?: FieldSize
  /** Static state for the /ui showcase. */
  forceState?: 'focus'
}

export function TextField({
  label,
  error,
  required,
  size = '48',
  forceState,
  onFocus,
  onBlur,
  onChange,
  defaultValue,
  value,
  placeholder,
  ...rest
}: TextFieldProps) {
  const id = useId()
  const [focused, setFocused] = useState(forceState === 'focus')
  const [filled, setFilled] = useState(Boolean(defaultValue ?? value))
  const up = focused || filled
  const state: FieldState = { focused, filled, error }
  const g = FIELD_GEOMETRY[size]
  return (
    <div>
      <div style={{ height: `var(--control-h-${size})`, ...shellStyle(state) }}>
        <label htmlFor={id} style={{ ...labelStyle(up), top: up ? g.labelUp : g.labelTop }}>
          {label}
          {required ? '*' : ''}
        </label>
        <input
          id={id}
          required={required}
          aria-invalid={error ? true : undefined}
          value={value}
          defaultValue={defaultValue}
          // Show the placeholder only on focus so it never sits under the resting label.
          placeholder={focused ? placeholder : undefined}
          onFocus={(e) => {
            setFocused(true)
            onFocus?.(e)
          }}
          onBlur={(e) => {
            if (forceState !== 'focus') setFocused(false)
            onBlur?.(e)
          }}
          onChange={(e) => {
            setFilled(e.target.value.length > 0)
            onChange?.(e)
          }}
          style={{
            ...controlStyle,
            padding: `${g.padTop} var(--space-16) var(--space-4)`,
            lineHeight: g.lineHeight,
          }}
          {...rest}
        />
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </div>
  )
}

/**
 * Ukrainian phone — ONE field for every form (owner 06.12: footer call-back,
 * «Контакти», checkout). Behaviour and look follow the checkout field, the
 * reference: mask `+38 (0__) ___ __ __`, the value is the 10 national digits
 * (`0XXXXXXXXX`), complete at 10, an optional hint under the field, the error
 * text in primary red under the box. What differs per form stays a parameter
 * (owner: decided separately): the label (`floating` or `none` — then the mask
 * is the placeholder) and the height (48 in every form since owner 06.12).
 */
export const PHONE_MASK = '+38 (0__) ___ __ __'

/** Mask 10 digits (`0XXXXXXXXX`, partial allowed) into `+38 (0__) ___ __ __`. */
export function maskPhone(digits: string): string {
  if (!digits) return ''
  // digits start with the leading 0; the mask already shows it.
  const rest = digits.replace(/^0/, '')
  let i = 0
  return PHONE_MASK.replace(/_/g, () => (i < rest.length ? rest[i++] : '_'))
}

/** Raw input (mask characters, a pasted «+38…») → up to 10 national digits. */
export function phoneInputDigits(raw: string): string {
  let x = raw.replace(/\D/g, '')
  if (x.startsWith('38')) x = x.slice(2)
  return x.slice(0, 10)
}

/** Complete number — the checkout rule. */
export function isPhoneComplete(digits: string): boolean {
  return digits.replace(/\D/g, '').length >= 10
}

/** E.164 for storage / requests: `+380XXXXXXXXX`. */
export function phoneE164(digits: string): string {
  return `+38${digits.replace(/\D/g, '').slice(-10)}`
}

const phoneNoteStyle = (color: string) => ({
  margin: 'var(--space-4) 0 0',
  fontSize: 'var(--text-13)',
  lineHeight: 'var(--text-18)',
  color,
})

export function PhoneField({
  id: idProp,
  label: labelProp,
  required,
  labelMode = 'floating',
  size = '48',
  hint,
  error,
  value,
  onValueChange,
  className,
  forceState,
}: {
  id?: string
  label?: string
  /** Appends «*» to the label (as before) and sets `required`. */
  required?: boolean
  /** `floating` — label inside, rises on focus / when filled; `none` — no label, the mask is the placeholder (footer). */
  labelMode?: 'floating' | 'none'
  /** Control height; 48 in every form (owner 06.12, batch 4). */
  size?: FieldSize
  hint?: string
  /** Error text; also turns the border red. */
  error?: string
  /** 10 national digits (`0XXXXXXXXX`), partial while typing. */
  value: string
  onValueChange: (digits: string) => void
  className?: string
  forceState?: 'focus'
}) {
  const dict = useDictionary()
  const label = labelProp ?? dict.checkout.phone
  const autoId = useId()
  const id = idProp ?? autoId
  const [focused, setFocused] = useState(forceState === 'focus')
  const g = FIELD_GEOMETRY[size]
  const floating = labelMode === 'floating'
  const up = focused || value.length > 0
  const state: FieldState = { focused, filled: value.length > 0, error }
  return (
    <div className={className}>
      <div style={{ height: `var(--control-h-${size})`, ...shellStyle(state) }}>
        {floating ? (
          <label htmlFor={id} style={{ ...labelStyle(up), top: up ? g.labelUp : g.labelTop }}>
            {label}
            {required ? '*' : ''}
          </label>
        ) : null}
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required={required}
          aria-label={floating ? undefined : label}
          aria-invalid={error ? true : undefined}
          placeholder={floating ? undefined : PHONE_MASK}
          value={maskPhone(value)}
          onFocus={() => setFocused(true)}
          onBlur={() => forceState !== 'focus' && setFocused(false)}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onValueChange(phoneInputDigits(e.target.value))
          }
          style={{
            ...controlStyle,
            padding: floating ? `${g.padTop} var(--space-16) var(--space-4)` : '0 var(--space-16)',
            lineHeight: g.lineHeight,
          }}
        />
      </div>
      {error ? <p style={phoneNoteStyle('var(--color-primary)')}>{error}</p> : null}
      {hint ? <p style={phoneNoteStyle('var(--color-neutral-600)')}>{hint}</p> : null}
    </div>
  )
}

export type TextAreaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'style' | 'className'
> & { label: string; error?: string; forceState?: 'focus' }

export function TextArea({
  label,
  error,
  required,
  rows = 4,
  forceState,
  onFocus,
  onBlur,
  onChange,
  defaultValue,
  placeholder,
  ...rest
}: TextAreaProps) {
  const id = useId()
  const [focused, setFocused] = useState(forceState === 'focus')
  const [filled, setFilled] = useState(Boolean(defaultValue))
  const up = focused || filled
  const state: FieldState = { focused, filled, error }
  return (
    <div>
      <div style={shellStyle(state)}>
        <label htmlFor={id} style={labelStyle(up)}>
          {label}
          {required ? '*' : ''}
        </label>
        <textarea
          id={id}
          rows={rows}
          required={required}
          aria-invalid={error ? true : undefined}
          defaultValue={defaultValue}
          placeholder={focused ? placeholder : undefined}
          onFocus={(e) => {
            setFocused(true)
            onFocus?.(e)
          }}
          onBlur={(e) => {
            if (forceState !== 'focus') setFocused(false)
            onBlur?.(e)
          }}
          onChange={(e) => {
            setFilled(e.target.value.length > 0)
            onChange?.(e)
          }}
          style={{ ...controlStyle, height: 'auto', resize: 'vertical', display: 'block' }}
          {...rest}
        />
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </div>
  )
}

/** Floating-label native select with a line-set chevron. */
export function Select({
  label,
  required,
  error,
  options,
  defaultValue = '',
  onChange,
  forceState,
}: {
  label: string
  required?: boolean
  error?: string
  options: { value: string; label: string }[]
  defaultValue?: string
  onChange?: (value: string) => void
  forceState?: 'focus'
}) {
  const id = useId()
  const [focused, setFocused] = useState(forceState === 'focus')
  const [filled, setFilled] = useState(Boolean(defaultValue))
  const up = focused || filled
  const state: FieldState = { focused, filled, error }
  return (
    <div>
      <div style={{ height: 'var(--control-h-56)', ...shellStyle(state) }}>
        <label htmlFor={id} style={labelStyle(up)}>
          {label}
          {required ? '*' : ''}
        </label>
        <select
          id={id}
          required={required}
          aria-invalid={error ? true : undefined}
          defaultValue={defaultValue}
          onFocus={() => setFocused(true)}
          onBlur={() => forceState !== 'focus' && setFocused(false)}
          onChange={(e) => {
            setFilled(e.target.value.length > 0)
            onChange?.(e.target.value)
          }}
          style={{
            ...controlStyle,
            appearance: 'none',
            cursor: 'pointer',
            paddingRight: 'var(--space-48)',
          }}
        >
          <option value="" disabled hidden />
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon
          size="20"
          style={{
            position: 'absolute',
            right: 'var(--space-16)',
            top: '50%',
            transform: 'translateY(-50%)',
            pointerEvents: 'none',
            color: 'var(--color-neutral-900)',
          }}
        />
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </div>
  )
}

/** Checkbox with a line-set check. */
export function Checkbox({
  label,
  checked,
  defaultChecked,
  onChange,
  forceState,
}: {
  label: ReactNode
  checked?: boolean
  defaultChecked?: boolean
  onChange?: (checked: boolean) => void
  forceState?: 'checked'
}) {
  const [internal, setInternal] = useState(defaultChecked ?? false)
  const isChecked = checked ?? internal ?? forceState === 'checked'
  const on = forceState === 'checked' ? true : isChecked
  return (
    <label className="inline-flex cursor-pointer items-start" style={{ gap: 'var(--space-12)' }}>
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 items-center justify-center"
        style={{
          width: 'var(--icon-24)',
          height: 'var(--icon-24)',
          borderRadius: 'var(--radius-xs)',
          border: `var(--border-hairline) solid ${on ? 'var(--color-primary)' : 'var(--color-neutral-300)'}`,
          background: on ? 'var(--color-primary)' : 'transparent',
          color: 'var(--color-neutral-0)',
          transition: `background var(--duration-150) var(--ease-brand), border-color var(--duration-150) var(--ease-brand)`,
        }}
      >
        {on ? <CheckIcon size="16" /> : null}
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        defaultChecked={defaultChecked}
        onChange={(e) => {
          setInternal(e.target.checked)
          onChange?.(e.target.checked)
        }}
      />
      <span
        style={{
          fontSize: 'var(--text-14)',
          lineHeight: 'var(--text-14--line-height)',
          color: 'var(--color-neutral-600)',
        }}
      >
        {label}
      </span>
    </label>
  )
}

/**
 * Form-level error under the submit button (leads, owner 06.12): the checkout
 * error look (`.dls-co__err` — 13px, primary red), announced to screen readers.
 */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" style={phoneNoteStyle('var(--color-primary)')}>
      {children}
    </p>
  )
}

/**
 * Bot trap (leads): a text field people never see or reach — visually hidden,
 * out of the tab order and the accessibility tree. Bots that fill every input
 * fill it too; the server then drops the submission (src/lib/leads).
 */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div aria-hidden="true" className="sr-only">
      <label>
        Website
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  )
}
