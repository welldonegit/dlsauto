'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { Locale } from '@/i18n/config'
import type { Dictionary } from '@/i18n/dictionaries'
import {
  trackBeginCheckout,
  trackRemoveFromCart,
  trackViewCart,
  type CartEventItem,
} from '@/lib/analytics'
import {
  cartApplyRecheck,
  cartRemove,
  cartSetQty,
  cartTotal,
  onCartClose,
  onCartOpen,
  useCartItems,
  type CartItem,
} from '@/lib/cart'
import { amountLeft, minOrderReached, progressPct } from '@/lib/cartRules'
import { productImageSrc } from '@/lib/product-image'
import type { Availability } from '@/lib/rules'

/**
 * Cart drawer (DLSCart) — mounted once in the layout, like ToastHost. Slides in
 * from the right with a blurred overlay; Esc / overlay / X close it. On open it
 * re-checks the cart against the server (prompt §А): price and available qty are
 * refreshed and sold/reserved lines are marked and excluded from the total and
 * from the minimum-order gate. The cart itself lives in localStorage (src/lib/cart).
 */

const groupThousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
const uah = (n: number) => `${groupThousands(n)} ₴`

type CartDict = Dictionary['cart']

export function CartHost({
  minOrder,
  locale,
  dict,
}: {
  minOrder: number
  locale: Locale
  dict: CartDict
}) {
  const router = useRouter()
  const items = useCartItems()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [status, setStatus] = useState<Record<string, Availability>>({})
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const prefix = locale === 'uk' ? '' : '/ru'

  const doClose = useCallback(() => {
    setOpen(false)
    document.body.style.overflow = ''
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setMounted(false), 300)
  }, [])

  // Re-check the cart on the server whenever the drawer opens (price + availability).
  const recheck = useCallback(async () => {
    const skus = items.map((it) => it.sku)
    if (!skus.length) {
      setStatus({})
      return
    }
    try {
      const res = await fetch(
        `/api/cart?skus=${encodeURIComponent(skus.join(','))}&locale=${locale}`,
        { cache: 'no-store' },
      )
      const data = (await res.json()) as {
        lines: {
          sku: string
          name: string
          price: number
          city: string
          availability: Availability
          maxQty: number
        }[]
      }
      const patch: Record<string, { price: number; maxQty: number; name: string; city: string }> =
        {}
      const next: Record<string, Availability> = {}
      for (const l of data.lines) {
        patch[l.sku] = { price: l.price, maxQty: l.maxQty, name: l.name, city: l.city }
        next[l.sku] = l.availability
      }
      // Any SKU the server did not return is gone (hidden/deleted) → treat as sold.
      for (const sku of skus) if (!(sku in next)) next[sku] = 'sold'
      cartApplyRecheck(patch)
      setStatus(next)
    } catch {
      // Network hiccup — keep the snapshot; the order action re-checks again (Р28).
    }
  }, [items, locale])

  useEffect(() => {
    const openHandler = () => {
      clearTimeout(hideTimer.current)
      setMounted(true)
      setOpen(true)
      document.body.style.overflow = 'hidden'
      void recheck()
      trackViewCart(items.map(toEvent))
    }
    const unOpen = onCartOpen(openHandler)
    const unClose = onCartClose(doClose)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') doClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      unOpen()
      unClose()
      window.removeEventListener('keydown', onKey)
    }
  }, [recheck, doClose, items])

  useEffect(
    () => () => {
      document.body.style.overflow = ''
      clearTimeout(hideTimer.current)
    },
    [],
  )

  const availOf = (sku: string): Availability => status[sku] ?? 'in_stock'
  const isOk = (it: CartItem) => availOf(it.sku) === 'in_stock'
  const validItems = items.filter(isOk)
  const total = cartTotal(validItems)
  const reached = minOrderReached(total, minOrder)
  const belowMin = !reached
  const left = amountLeft(total, minOrder)
  const progress = progressPct(total, minOrder)
  const empty = items.length === 0

  const remove = (it: CartItem) => {
    trackRemoveFromCart(toEvent(it))
    cartRemove(it.sku)
  }
  const goCheckout = () => {
    if (!reached) return
    trackBeginCheckout(validItems.map(toEvent))
    doClose()
    router.push(`${prefix}/checkout`)
  }

  if (!mounted && !open) return null

  return (
    <div className="dls-cart" data-open={open ? 'true' : 'false'} aria-hidden={!open}>
      <div className="dls-cart__overlay" onClick={doClose} aria-hidden="true" />
      <aside
        className="dls-cart__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
      >
        <div className="dls-cart__head">
          <h2 id="cart-title" className="dls-cart__h2">
            {dict.title}
          </h2>
          <button
            type="button"
            className="dls-cart__close"
            onClick={doClose}
            aria-label={dict.close}
          >
            <CloseGlyph />
          </button>
        </div>

        {empty ? (
          <div className="dls-cart__empty">
            <CartGlyph />
            <p className="dls-cart__empty-text">{dict.empty}</p>
            <a
              href={`${prefix}/catalog`}
              onClick={doClose}
              className="dls-fill dls-cart__empty-cta"
            >
              {dict.toCatalog}
            </a>
          </div>
        ) : (
          <>
            <div className="dls-cart__list">
              {items.map((it) => {
                const avail = availOf(it.sku)
                const gone = avail !== 'in_stock'
                return (
                  <div key={it.sku} className="dls-cart__item" data-gone={gone ? 'true' : 'false'}>
                    <div className="dls-cart__thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={productImageSrc(it.photo).src} alt="" />
                    </div>
                    <div className="dls-cart__body">
                      <p className="dls-cart__name">{it.name}</p>
                      {it.city ? (
                        <p className="dls-cart__city">
                          <span className="dls-cart__dot" aria-hidden="true" />
                          {it.city}
                        </p>
                      ) : null}
                      {it.donor ? <p className="dls-cart__donor">{it.donor}</p> : null}
                      <p className="dls-cart__oem">
                        {dict.article} {it.sku}
                      </p>
                      {gone ? (
                        <p className="dls-cart__gone" role="status">
                          {avail === 'reserved' ? dict.reservedNote : dict.soldNote}
                        </p>
                      ) : it.maxQty > 1 ? (
                        <Stepper it={it} dict={dict} />
                      ) : (
                        <p className="dls-cart__unit">{dict.unit}</p>
                      )}
                      <div className="dls-cart__row">
                        <span className="dls-cart__price">{uah(it.price * it.qty)}</span>
                        <button
                          type="button"
                          className="dls-cart__remove"
                          onClick={() => remove(it)}
                        >
                          {dict.remove}
                          <CloseGlyph small />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="dls-cart__foot">
              {belowMin ? (
                <div className="dls-cart__alert" role="alert">
                  <AlertGlyph />
                  <p>
                    {dict.minPre} <b>{uah(minOrder)}</b>. {dict.minAdd} <b>{uah(left)}</b>
                  </p>
                </div>
              ) : null}
              {belowMin ? (
                <div className="dls-cart__progress-wrap">
                  <div className="dls-cart__track">
                    <div
                      className="dls-cart__bar"
                      style={{ width: `${progress}%` }}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="dls-cart__progress-row">
                    <span>{dict.progress.replace('{min}', uah(minOrder))}</span>
                    <b>{uah(total)}</b>
                  </div>
                </div>
              ) : null}
              <div className="dls-cart__total-row">
                <span>{dict.total}</span>
                <span className="dls-cart__total">{uah(total)}</span>
              </div>
              <button
                type="button"
                className="dls-cart__cta"
                disabled={belowMin}
                onClick={goCheckout}
              >
                {dict.checkout}
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

function Stepper({ it, dict }: { it: CartItem; dict: CartDict }) {
  return (
    <div className="dls-cart__qty" role="group">
      <button
        type="button"
        aria-label={dict.qtyLess}
        disabled={it.qty <= 1}
        onClick={() => cartSetQty(it.sku, it.qty - 1)}
      >
        −
      </button>
      <span aria-live="polite">{it.qty}</span>
      <button
        type="button"
        aria-label={dict.qtyMore}
        disabled={it.qty >= it.maxQty}
        onClick={() => cartSetQty(it.sku, it.qty + 1)}
      >
        +
      </button>
    </div>
  )
}

const toEvent = (it: CartItem): CartEventItem => ({
  sku: it.sku,
  name: it.name,
  price: it.price,
  qty: it.qty,
  category: it.category,
  model: it.donor,
})

function CloseGlyph({ small = false }: { small?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={small ? 16 : 20}
      height={small ? 16 : 20}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  )
}

function CartGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={48}
      height={48}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </svg>
  )
}

function AlertGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  )
}
