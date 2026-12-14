import { socialHref } from './social'

/**
 * Show rule of the «DLSAuto у Telegram» block (STAGE_TELEGRAM_BLOCK, owner
 * 10.12): the link is the channel — `settings.socials.telegram`, or, when that
 * is empty, `settings.messengers.telegram` (owner 14.12; `telegramChannelLink`).
 * No link (empty or `#`) hides the block; so does a block with no heading and
 * no filled item. Items with neither
 * title nor text are dropped; an unknown icon falls back to `service`.
 */
export type TelegramIcon = 'service' | 'parts' | 'buyout'

export type TelegramBlockInput = {
  heading?: string | null
  items?: { icon?: string | null; title?: string | null; text?: string | null }[] | null
}

export type TelegramBlockView = {
  href: string
  items: { icon: TelegramIcon; title: string; text: string }[]
}

/** The channel link: «Соцмережі» → Telegram first, else «Месенджери» → Telegram. */
export function telegramChannelLink(settings: {
  socials?: { telegram?: string | null } | null
  messengers?: { telegram?: string | null } | null
}): string | null {
  return socialHref(settings.socials?.telegram) ?? socialHref(settings.messengers?.telegram)
}

const isIcon = (v: unknown): v is TelegramIcon => v === 'service' || v === 'parts' || v === 'buyout'

export function telegramBlockView(
  block: TelegramBlockInput,
  link: string | null | undefined,
): TelegramBlockView | null {
  const href = socialHref(link)
  if (!href) return null
  const items = (block.items ?? [])
    .map((i) => ({
      icon: isIcon(i.icon) ? i.icon : ('service' as const),
      title: i.title?.trim() ?? '',
      text: i.text?.trim() ?? '',
    }))
    .filter((i) => i.title || i.text)
  if (!block.heading?.trim() && !items.length) return null
  return { href, items }
}
