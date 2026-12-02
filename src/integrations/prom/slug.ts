import { slugify } from '@/lib/rules'

/**
 * Product slug for the Prom import (owner 02.12). The slug is the transliterated
 * NAME only — the article (sku) is NOT appended. Appending it used to double the
 * old Prom code in the URL, because the Prom name already ends with that code and
 * the temp sku was the same code (`…-4943873-4943873-…`). The URL still resolves
 * by the sku in its tail, so the slug carries no code and need not be unique.
 */
export function productSlug(name: string): string {
  return slugify(name)
}
