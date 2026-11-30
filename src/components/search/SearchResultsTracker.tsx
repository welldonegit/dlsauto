'use client'

import { useEffect } from 'react'

import { trackViewSearchResults } from '@/lib/analytics'

/**
 * Fires the GA4 `view_search_results` event once per query/result-count (DEV_CONTEXT
 * §8). Rendered on the /search results page; no visual output.
 */
export function SearchResultsTracker({ q, count }: { q: string; count: number }) {
  useEffect(() => {
    if (q) trackViewSearchResults(q, count)
  }, [q, count])
  return null
}
