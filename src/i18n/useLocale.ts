'use client'

import { usePathname } from 'next/navigation'

import type { Locale } from './config'
import { getDictionary, type Dictionary } from './dictionaries'

/**
 * Locale of a client component from the route (STAGE_RU_4, owner 21.12): `/ru…`
 * → ru, anything else → uk. No cookie or header read — pages stay prerenderable
 * (ADR 0009). `usePathname` may report the middleware's internal `/uk/…` too.
 * A component that already gets `locale` as a prop uses the prop.
 */
export function localeOfPath(pathname: string | null | undefined): Locale {
  return /^\/ru(?=\/|$)/.test(pathname ?? '') ? 'ru' : 'uk'
}

export function useLocale(): Locale {
  return localeOfPath(usePathname())
}

export function useDictionary(): Dictionary {
  return getDictionary(useLocale())
}
