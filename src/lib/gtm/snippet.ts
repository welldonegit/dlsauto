/**
 * The official GTM loader (Tag Manager «Install» snippet, also in Google's
 * «Use Tag Manager with a CSP» guide), with the container ID filled in. The ID
 * must already be validated (`normalizeGtmId`); it is still JSON-encoded so the
 * inline script can never be broken out of.
 */
export const GTM_ORIGIN = 'https://www.googletagmanager.com'

export function gtmLoaderScript(id: string): string {
  return (
    "(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});" +
    "var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';" +
    `j.async=true;j.src='${GTM_ORIGIN}/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);` +
    `})(window,document,'script','dataLayer',${JSON.stringify(id)});`
  )
}

/** The `<noscript>` iframe of the official snippet. */
export function gtmNoscriptSrc(id: string): string {
  return `${GTM_ORIGIN}/ns.html?id=${encodeURIComponent(id)}`
}
