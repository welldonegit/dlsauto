import { NextResponse, type NextRequest } from 'next/server'

import { evaluateBasicAuth } from '@/lib/basic-auth'
import { isProductionSite } from '@/lib/env'
import { defaultLocale, localeCookie } from '@/i18n/config'

/**
 * Non-page paths (API, admin, Next internals, files with an extension) are not
 * rewritten onto the /[locale] segment. They still flow through middleware so
 * the site-wide basic auth (below) can gate them.
 */
function isPageRoute(pathname: string): boolean {
  if (
    pathname.startsWith('/api') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/_next')
  ) {
    return false
  }
  if (pathname === '/favicon.ico' || pathname === '/robots.txt' || pathname === '/sitemap.xml') {
    return false
  }
  // Anything with a file extension (e.g. /sitemap/0.xml, /image.png).
  if (/\.[^/]+$/.test(pathname)) return false
  return true
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Site-wide basic auth for a closed (non-prod) environment. Enabled only when
  // BASIC_AUTH_USER/PASSWORD are set; /api/health, /api/webhooks/* and image
  // sources (GET/HEAD) stay open; the Payload admin keeps its own login on top.
  // See isBasicAuthExempt in src/lib/basic-auth.ts.
  const auth = evaluateBasicAuth({
    pathname,
    method: request.method,
    authorization: request.headers.get('authorization'),
  })
  if (auth === 'unauthorized') {
    return new NextResponse('Authentication required.', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="DLSAuto", charset="UTF-8"' },
    })
  }

  // API / admin / internals: let them through untouched (no locale rewrite).
  if (!isPageRoute(pathname)) {
    return NextResponse.next()
  }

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
  // Run on everything except build assets, so basic auth can gate pages, the
  // admin, the API and the image optimizer (/_next/image — its sources are
  // exempt, the optimizer itself is not). Non-page paths pass straight through
  // (see isPageRoute).
  matcher: ['/((?!_next/static|favicon.ico).*)'],
}
