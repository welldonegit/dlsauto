import type { Metadata } from 'next'

import { getSettings } from '@/lib/data'
import { coreMetadata, ruIndexed } from '@/lib/meta'

/**
 * Whether the ru version is open to indexing right now — from the cached
 * settings (tag `settings`, dropped by the settings hook, so a change in the
 * admin reaches pages and the sitemap on the next request). SEO C1.
 */
export async function getRuOpen(): Promise<boolean> {
  return ruIndexed(await getSettings('uk'))
}

/** `coreMetadata` with the ru-indexing switch read from settings. */
export async function pageMetadata(
  args: Omit<Parameters<typeof coreMetadata>[0], 'ruOpen'>,
): Promise<Metadata> {
  return coreMetadata({ ...args, ruOpen: await getRuOpen() })
}
