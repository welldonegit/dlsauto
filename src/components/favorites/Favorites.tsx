'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ProductCard, type ProductCardData } from '@/components/ProductCard'
import { Container } from '@/components/ui/layout'
import type { Locale } from '@/i18n/config'
import { addProductsToCart } from '@/lib/cartAdd'
import type { CarInfo, FavoritesData } from '@/lib/favorites'
import { useWishlistIds, wishlistClear, wishlistItems } from '@/lib/wishlist'
import { PageHeading, SectionHeading } from '@/components/ui/SectionHeading'

/**
 * «Обране» page (DLSFavorites). The wishlist lives in localStorage, so on mount we
 * read the SKUs + selected car and ask the server (one action) for their card data
 * plus a few more parts for the car. The list then renders the same grid and the
 * same ProductCard as the catalog (owner 02.12): its heart removes a card (the list
 * drops it via the live wishlist set), «Очистити список» empties it, «Додати все в
 * кошик» skips sold. noindex (set by the route).
 */

/** Read the selected-car model slug straight from the cookie (the hook's value lags
 * one render behind hydration, which would make the mount-time load miss the car). */
function carSlugFromCookie(): string | null {
  try {
    const m = document.cookie.match(/(?:^|; )dls_car=([^;]*)/)
    if (!m) return null
    return (JSON.parse(decodeURIComponent(m[1])) as { slug?: string }).slug ?? null
  } catch {
    return null
  }
}

export function Favorites({ locale }: { locale: Locale }) {
  const prefix = locale === 'uk' ? '' : '/ru'
  const [ready, setReady] = useState(false)
  const [cards, setCards] = useState<ProductCardData[]>([])
  const [more, setMore] = useState<ProductCardData[]>([])
  const [carInfo, setCarInfo] = useState<CarInfo | null>(null)
  // Live wishlist membership: hearting off a card (via ProductCard) drops it here.
  const wishlisted = useWishlistIds()

  // Load once on mount from the wishlist SKUs + the car cookie.
  useEffect(() => {
    let alive = true
    const skus = wishlistItems()
    const carSlug = carSlugFromCookie()
    const qs = new URLSearchParams({ skus: skus.join(','), locale })
    if (carSlug) qs.set('car', carSlug)
    fetch(`/api/favorites?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => r.json() as Promise<FavoritesData>)
      .then((data) => {
        if (!alive) return
        setCards(data.cards)
        setMore(data.more)
        setCarInfo(data.car)
        setReady(true)
      })
      .catch(() => {
        if (alive) setReady(true) // show the (empty) page rather than a stuck spinner
      })
    return () => {
      alive = false
    }
    // Load only on mount — the list is managed locally afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const clearAll = () => wishlistClear()

  // Only cards still in the wishlist are shown (the heart removes them live).
  const visible = cards.filter((c) => wishlisted.has(c.id))
  const addAll = () => addProductsToCart(visible)

  if (!ready) return <main className="dls-fav" aria-busy="true" />

  const isEmpty = visible.length === 0

  return (
    <main className="dls-fav">
      <Container>
        <nav aria-label="Хлібні крихти" className="dls-fav__crumbs">
          <Link href={`${prefix}/`} className="dls-fav__crumbLink">
            Головна
          </Link>
          <span aria-hidden>/</span>
          <span aria-current="page">Обране</span>
        </nav>

        <div className="dls-fav__head">
          <PageHeading className="dls-fav__h1">
            Обране
            {!isEmpty ? <span className="dls-fav__count">{visible.length}</span> : null}
          </PageHeading>
          {!isEmpty ? (
            <div className="dls-fav__actions">
              <button type="button" onClick={addAll} className="dls-fav__addAll">
                Додати все в кошик
              </button>
              <button type="button" onClick={clearAll} className="dls-fav__clear">
                Очистити список
              </button>
            </div>
          ) : null}
        </div>

        {isEmpty ? (
          <div className="dls-fav__empty">
            <svg viewBox="0 0 24 24" aria-hidden className="dls-fav__emptyIco">
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
            <p className="dls-fav__emptyTitle">В обраному поки порожньо</p>
            <p className="dls-fav__emptyText">
              Натискайте серце на картці товару — деталь збережеться тут
            </p>
            <Link href={`${prefix}/catalog`} className="dls-fav__emptyBtn">
              До каталогу
            </Link>
          </div>
        ) : (
          <div className="dls-cat-page__grid">
            {visible.map((c) => (
              <div key={c.id} className="dls-cat-page__cell">
                <ProductCard data={c} listId="favorites" listName="Обране" />
              </div>
            ))}
          </div>
        )}
      </Container>

      {!isEmpty && more.length && carInfo ? (
        <section aria-labelledby="fav-more" className="dls-fav__more">
          <Container>
            <div className="dls-fav__moreHead">
              <SectionHeading id="fav-more" className="dls-fav__moreTitle">
                Ще на ваше авто
              </SectionHeading>
              <p className="dls-fav__moreCar">
                {carInfo.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={carInfo.logo} alt="" />
                ) : null}
                <span>{carInfo.label}</span>
              </p>
            </div>
          </Container>
          <MoreRail items={more} />
        </section>
      ) : null}
    </main>
  )
}

function MoreRail({ items }: { items: ProductCardData[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)

  const sync = useCallback(() => {
    const el = ref.current
    if (!el) return
    setAtStart(el.scrollLeft <= 2)
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
  }, [])
  useEffect(() => {
    sync()
  }, [sync])

  const nudge = (dir: number) => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: dir * Math.min(360, el.clientWidth * 0.9), behavior: 'smooth' })
  }

  return (
    <div className="dls-fav__railOuter">
      <Container>
        <div className="dls-fav__railArrows">
          <button
            type="button"
            aria-label="Попередні"
            onClick={() => nudge(-1)}
            disabled={atStart}
            className="dls-fav__railArrow"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Наступні"
            onClick={() => nudge(1)}
            disabled={atEnd}
            className="dls-fav__railArrow"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </div>
      </Container>
      <div ref={ref} onScroll={sync} className="dls-rail dls-fav__rail">
        {items.map((c) => (
          <div key={c.id} className="dls-fav__railCell">
            <ProductCard data={c} listId="favorites-more" listName="Ще на ваше авто" />
          </div>
        ))}
      </div>
    </div>
  )
}
