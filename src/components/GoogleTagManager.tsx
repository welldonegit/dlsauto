import Script from 'next/script'

import { gtmLoaderScript, gtmNoscriptSrc } from '@/lib/gtm/snippet'

/**
 * Google Tag Manager (polish 2): `next/script` + the official snippet, no
 * dependency. `id` comes from settings.gtmId via the cached getSettings (no
 * cookies/headers — the shell stays prerenderable, ADR 0009). No ID → renders
 * nothing, so not a single request goes to googletagmanager.com.
 */
export function GoogleTagManager({ id }: { id: string | null }) {
  if (!id) return null
  return (
    <>
      <Script id="gtm-loader" strategy="afterInteractive">
        {gtmLoaderScript(id)}
      </Script>
      <noscript>
        <iframe
          src={gtmNoscriptSrc(id)}
          height="0"
          width="0"
          title="Google Tag Manager"
          style={{ display: 'none', visibility: 'hidden' }}
        />
      </noscript>
    </>
  )
}
