import { NextResponse, type NextRequest } from 'next/server'

import { isProductionSite } from '@/lib/env'
import { defaultLocale, localeCookie } from '@/i18n/config'

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const isRu = pathname === '/ru' || pathname.startsWith('/ru/')
  const locale = isRu ? 'ru' : defaultLocale

  // Expose the resolved locale to server components that can't read params
  // (e.g. not-found.tsx) via a request header.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-dls-locale', locale)

  let response: NextResponse
  if (locale === defaultLocale) {
    // uk has no URL prefix → rewrite onto the internal /[locale] segment.
    const url = request.nextUrl.clone()
    url.pathname = `/${defaultLocale}${pathname === '/' ? '' : pathname}`
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } })
  } else {
    // /ru/... already maps onto the [locale] segment.
    response = NextResponse.next({ request: { headers: requestHeaders } })
  }

  // Remember the current language. No automatic redirect by Accept-Language.
  response.cookies.set(localeCookie, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  })

  // Non-production (stage, local): forbid indexing of every page as a header,
  // alongside robots.txt `Disallow: /` (Stage 8a §2). Read at request time —
  // one image serves stage and prod, so this can't be baked at build.
  if (!isProductionSite()) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  return response
}

export const config = {
  // Page routes only — skip API, admin, Next internals and files with extensions.
  matcher: [
    '/((?!api|admin|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)',
  ],
}
