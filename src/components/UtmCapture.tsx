'use client'

import { useEffect } from 'react'

/**
 * First-touch UTM capture (DEV_CONTEXT §5, prompt §В). On the first page with
 * utm_* params we store them in the `dls_utm` cookie for 30 days — but only if
 * the cookie is absent (first touch wins). The checkout server action reads this
 * cookie and writes it onto the order. Mounted once in the layout.
 */
const KEYS = ['source', 'medium', 'campaign', 'content', 'term'] as const

export function UtmCapture() {
  useEffect(() => {
    try {
      if (document.cookie.includes('dls_utm=')) return // first touch already recorded
      const p = new URLSearchParams(window.location.search)
      const utm: Record<string, string> = {}
      for (const k of KEYS) {
        const val = p.get(`utm_${k}`)
        if (val) utm[k] = val
      }
      if (!Object.keys(utm).length) return
      const value = encodeURIComponent(JSON.stringify(utm))
      document.cookie = `dls_utm=${value}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax`
    } catch {
      // storage/url unavailable — nothing to capture
    }
  }, [])
  return null
}
