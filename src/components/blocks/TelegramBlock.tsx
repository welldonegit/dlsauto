import type { ReactNode } from 'react'

import { Button } from '@/components/ui/Button'
import { TelegramIcon } from '@/components/ui/icons'
import { Container } from '@/components/ui/layout'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { getSettings } from '@/lib/data'
import { localizeHref } from '@/lib/locale-href'
import {
  type TelegramIcon as Icon,
  telegramBlockView,
  telegramChannelLink,
} from '@/lib/telegram-block'

import type { BlockComponentProps } from './BlockRenderer'

/**
 * «DLSAuto у Telegram» (STAGE_TELEGRAM_BLOCK, owner 10.12; export
 * `telegram-block/`). Composition from the export — a white card: left, the
 * Telegram mark, H2, text and the subscribe button; right, up to three
 * directions (icon tile, H3, description). Below 1024 one column and the button
 * moves under the list (the export duplicates it: `--wide` / `--narrow`). The
 * look is the system's (owner rule, as for vacancies): tokens, `SectionHeading`,
 * `Button` lg, the white system card; export sizes off the scale went to the
 * nearest token (ties up). The link is `settings.socials.telegram`, else
 * `settings.messengers.telegram` (owner 14.12, `telegramChannelLink`); no link,
 * or no heading and no items → nothing renders. No animation besides the
 * system button fill (as in the export).
 */

const INK = { stroke: 'var(--color-neutral-900)' }
const RED = { stroke: 'var(--color-primary)' }
const RED_FILLED = { stroke: 'var(--color-primary)', fill: 'var(--color-primary)' }

// The export's two-tone line glyphs (32 grid): ink outline + one primary detail.
const GLYPHS: Record<Icon, ReactNode> = {
  service: (
    <>
      <path
        style={INK}
        d="M21 5.4a6.2 6.2 0 0 0-7.2 8.3L5.2 22.3a2.5 2.5 0 0 0 3.5 3.5l8.6-8.6a6.2 6.2 0 0 0 8.3-7.2l-3.8 3.8-3.3-.8-.8-3.3L21 5.4Z"
      />
      <path style={RED_FILLED} d="M6.4 24.6a0.6 0.6 0 1 0 1.2 0a0.6 0.6 0 1 0 -1.2 0" />
    </>
  ),
  parts: (
    <>
      <path
        style={INK}
        d="M7.5 16a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0M16 4v3.5M16 24.5V28M4 16h3.5M24.5 16H28M7.5 7.5l2.5 2.5M22 22l2.5 2.5M7.5 24.5 10 22M22 10l2.5-2.5"
      />
      <path style={RED} d="M12.8 16a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0" />
    </>
  ),
  buyout: (
    <>
      <path
        style={INK}
        d="M3.5 21.5v-4.8l2.7-5.5a2.6 2.6 0 0 1 2.3-1.4h11.8a2.6 2.6 0 0 1 2 1l3.6 4.4 1.6.6a1.9 1.9 0 0 1 1.2 1.8v3.9h-2.2M3.5 21.5h2.7m5.4 0h8.6M6.2 21.5a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0M20.2 21.5a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0"
      />
      <path style={RED_FILLED} d="M9 15.2l1.7-3.4h4.6v3.4H9ZM18 11.8h2.1l2.7 3.4H18v-3.4Z" />
    </>
  ),
}

export async function TelegramBlock({
  id,
  heading,
  text,
  buttonLabel,
  items,
  locale,
}: BlockComponentProps<'telegram'>) {
  const settings = await getSettings(locale)
  const view = telegramBlockView({ heading, items }, telegramChannelLink(settings))
  if (!view) return null
  const { items: list } = view
  const href = localizeHref(view.href, locale)

  const headingId = `tg-${id ?? 'block'}`
  const button = (fullWidth: boolean) =>
    buttonLabel ? (
      <Button href={href} target="_blank" rel="noopener" size="lg" fullWidth={fullWidth}>
        {buttonLabel}
      </Button>
    ) : null

  return (
    <section aria-labelledby={heading ? headingId : undefined}>
      <Container>
        <div
          className="grid grid-cols-1 gap-y-[var(--space-32)] px-[var(--space-16)] pt-[var(--space-32)] pb-[var(--space-16)] md:px-[var(--space-32)] md:pt-[var(--space-40)] md:pb-[var(--space-32)] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-[var(--space-48)] lg:p-[var(--space-48)] wide:gap-x-[var(--space-80)] wide:p-[var(--space-64)]"
          style={{
            background: 'var(--color-neutral-white)',
            border: 'var(--border-hairline) solid var(--color-neutral-200)',
            borderRadius: 'var(--radius-lg)',
          }}
        >
          {/* intro: mark, H2, text, button (≥1024) pinned to the bottom */}
          <div className="flex min-w-0 flex-col items-start">
            <span
              aria-hidden="true"
              className="mb-[var(--space-24)] flex size-[var(--control-h-56)] shrink-0 items-center justify-center md:mb-[var(--space-32)] md:size-[var(--space-64)]"
              style={{
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-brand-telegram)',
                color: 'var(--color-neutral-0)',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <TelegramIcon size="32" />
            </span>
            {heading ? (
              <SectionHeading id={headingId} style={{ textWrap: 'balance' }}>
                {heading}
              </SectionHeading>
            ) : null}
            {text ? (
              <p
                className="mt-[var(--space-16)] mb-0 text-16 md:text-18 lg:mb-[var(--space-32)]"
                style={{
                  maxWidth: '40rem',
                  color: 'var(--color-neutral-600)',
                  textWrap: 'pretty',
                }}
              >
                {text}
              </p>
            ) : null}
            <div className="mt-auto hidden lg:block">{button(false)}</div>
          </div>

          {/* directions */}
          {list.length ? (
            <ul
              className="m-0 flex min-w-0 list-none flex-col p-0"
              style={{ gap: 'var(--space-12)' }}
            >
              {list.map((item, i) => (
                <li
                  key={i}
                  className="grid grid-cols-[var(--control-h-56)_minmax(0,1fr)] items-center gap-[var(--space-16)] p-[var(--space-16)] md:grid-cols-[var(--space-64)_minmax(0,1fr)] md:gap-[var(--space-24)] md:p-[var(--space-24)] lg:px-[var(--space-32)]"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--color-neutral-50)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-[var(--control-h-56)] items-center justify-center md:size-[var(--space-64)]"
                    style={{
                      borderRadius: 'var(--radius-lg)',
                      background: 'var(--color-neutral-white)',
                      border: 'var(--border-hairline) solid var(--color-neutral-200)',
                      boxShadow: 'var(--shadow-sm)',
                    }}
                  >
                    <svg
                      viewBox="0 0 32 32"
                      className="dls-icon block"
                      style={{ width: 'var(--icon-32)', height: 'var(--icon-32)' }}
                    >
                      {GLYPHS[item.icon]}
                    </svg>
                  </span>
                  <div className="min-w-0">
                    {item.title ? (
                      <h3
                        className="text-18 font-semibold md:text-20"
                        style={{ margin: 0, color: 'var(--color-neutral-900)' }}
                      >
                        {item.title}
                      </h3>
                    ) : null}
                    {item.text ? (
                      <p
                        className="text-14 md:text-16"
                        style={{
                          margin: 'var(--space-4) 0 0',
                          color: 'var(--color-neutral-600)',
                          textWrap: 'pretty',
                        }}
                      >
                        {item.text}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {/* the button under the list below 1024 (export `--narrow`) */}
          {buttonLabel ? <div className="lg:hidden">{button(true)}</div> : null}
        </div>
      </Container>
    </section>
  )
}
