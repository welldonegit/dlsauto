'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

import { placeOrder } from '@/app/(frontend)/[locale]/checkout/actions'
import { PhoneField, isPhoneComplete, phoneE164 } from '@/components/ui/fields'
import { Container } from '@/components/ui/layout'
import type { Locale } from '@/i18n/config'
import type { Dictionary } from '@/i18n/dictionaries'
import {
  trackAddPaymentInfo,
  trackAddShippingInfo,
  trackPurchase,
  type CartEventItem,
} from '@/lib/analytics'
import { cartRemove, cartTotal, useCartItems, type CartItem } from '@/lib/cart'
import { productImageSrc } from '@/lib/product-image'
import { pickupMajority } from '@/lib/cartRules'
import { deliveryFieldErrors } from '@/lib/checkout-delivery'
import { MIN_CITY_QUERY, normalizeShippingQuery } from '@/integrations/shipping/normalize'
import type { ShippingCity, ShippingWarehouse } from '@/integrations/shipping/types'
import { paymentMethods, pluralUk } from '@/lib/rules'
import type { Availability } from '@/lib/rules'

/**
 * Checkout form + order summary (DLSCheckout). Contacts / delivery (Nova Poshta,
 * Delivery, pickup) / payment / comment, with a sticky order summary. The cart is
 * re-checked on the server on mount (prompt §А) — sold/reserved lines are marked
 * and excluded. Carrier city/warehouse autocomplete runs only when the key is
 * configured; otherwise the fields are plain text (prompt §Б). Submit places the
 * order through the `placeOrder` server action (atomic reservation, Р28); a
 * double click is ignored. Two layouts: ≥1024 two columns (sticky summary +
 * aside submit), below one column (collapsible summary + sticky bottom submit).
 */

const uah = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`

type CheckoutDict = Dictionary['checkout']
type PickupPoint = { id: number; city: string; address: string; hours: string }
type Delivery = 'np' | 'delivery' | 'pickup'
type Payment = 'card' | 'cod' | 'account' | 'prepayment'

export function Checkout({
  locale,
  minOrder,
  pickupPoints,
  payment,
  prepayment,
  npConfigured,
  deliveryConfigured,
  monopayConfigured,
  dict,
  freeLabel,
}: {
  locale: Locale
  minOrder: number
  pickupPoints: PickupPoint[]
  payment: { card: boolean; cod: boolean; account: boolean; prepayment: boolean }
  prepayment: { amount: number | null; text: string }
  npConfigured: boolean
  deliveryConfigured: boolean
  /** monoPay token present → offer online card; otherwise «на рахунок» is the cashless method. */
  monopayConfigured: boolean
  dict: CheckoutDict
  freeLabel: string
}) {
  const router = useRouter()
  const prefix = locale === 'uk' ? '' : '/ru'
  const items = useCartItems()
  const [status, setStatus] = useState<Record<string, Availability>>({})
  const [bulky, setBulky] = useState<Record<string, boolean>>({})

  const [v, setV] = useState({
    name: '',
    phone: '',
    email: '',
    comment: '',
    city: '',
    branch: '',
    door: '',
  })
  const [cityRef, setCityRef] = useState<string | null>(null)
  const [delivery, setDelivery] = useState<Delivery>('np')
  const [npType, setNpType] = useState<'branch' | 'door' | 'locker'>('branch')
  const [pickPt, setPickPt] = useState<number | null>(null)
  const firstPay: Payment = payment.cod ? 'cod' : 'account'
  const [pay, setPay] = useState<Payment>(firstPay)
  const [agree, setAgree] = useState(false)
  const [errs, setErrs] = useState<Record<string, boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [sumOpen, setSumOpen] = useState(false)
  const [citySugg, setCitySugg] = useState<ShippingCity[]>([])
  // Last city request: an older answer arriving late must not replace the list.
  const citySeq = useRef(0)
  const [branches, setBranches] = useState<ShippingWarehouse[]>([])
  // Picked branch ref (→ KeyCRM warehouse_ref); typed text has none.
  const [branchRef, setBranchRef] = useState<string | null>(null)
  const branchSeq = useRef(0)
  // Carrier the city / point fields were filled for (np by default).
  const lastCarrier = useRef<'np' | 'delivery'>('np')
  const shipFired = useRef<string | null>(null)
  const payFired = useRef<string | null>(null)
  const idemKey = useRef<string | null>(null)

  // ---- cart + server re-check (prompt §А) ----
  const toEvent = (it: CartItem): CartEventItem => ({
    sku: it.sku,
    name: it.name,
    price: it.price,
    qty: it.qty,
    category: it.category,
    model: it.donor,
  })
  useEffect(() => {
    const skus = items.map((i) => i.sku)
    if (!skus.length) return
    fetch(`/api/cart?skus=${encodeURIComponent(skus.join(','))}&locale=${locale}`, {
      cache: 'no-store',
    })
      .then(
        (r) =>
          r.json() as Promise<{
            lines: { sku: string; availability: Availability; bulky?: boolean }[]
          }>,
      )
      .then((d) => {
        const next: Record<string, Availability> = {}
        const nextBulky: Record<string, boolean> = {}
        for (const l of d.lines) {
          next[l.sku] = l.availability
          nextBulky[l.sku] = Boolean(l.bulky)
        }
        for (const s of skus) if (!(s in next)) next[s] = 'sold'
        setStatus(next)
        setBulky(nextBulky)
      })
      .catch(() => {})
    // Re-run only when the set of SKUs changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => i.sku).join(','), locale])

  const availOf = (sku: string): Availability => status[sku] ?? 'in_stock'
  const validItems = items.filter((it) => availOf(it.sku) === 'in_stock')
  const subtotal = cartTotal(validItems)
  // Bulky part in the cart → cash-on-delivery drops out, only prepayment / full
  // online payment remain (DEV_CONTEXT §5). Methods are recomputed from the
  // server-checked `bulky` flags.
  const hasBulky = validItems.some((it) => bulky[it.sku])
  const methods = paymentMethods(payment, hasBulky, monopayConfigured)
  // Effective choice: the user's pick while it is offered, else the first
  // available method (a bulky part can remove cash-on-delivery mid-session).
  // Derived, not stored — no setState in render/effect. Order = render order:
  // cash-on-delivery (small), «на рахунок», prepayment (bulky), card (if monoPay).
  const allowedPay: Payment[] = [
    ...(methods.cod ? (['cod'] as const) : []),
    ...(methods.account ? (['account'] as const) : []),
    ...(methods.prepayment ? (['prepayment'] as const) : []),
    ...(methods.card ? (['card'] as const) : []),
  ]
  const effPay: Payment = allowedPay.includes(pay) ? pay : (allowedPay[0] ?? pay)
  // «Передплата від {сумма} грн» — the site never computes or charges this amount,
  // it only shows it (DEV_CONTEXT §5). Grouped like other prices. The method is
  // offered only with an amount (prepaymentOffer, owner 19.12) — no fallback.
  const payPrepayName = prepayment.amount
    ? dict.payPrepay.replace(
        '{amount}',
        String(Math.round(prepayment.amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
      )
    : ''
  const post = delivery !== 'pickup'
  const provider = delivery === 'np' ? 'np' : 'delivery'
  const configured = delivery === 'np' ? npConfigured : deliveryConfigured
  const needsWarehouse = post && !(delivery === 'np' && npType === 'door')
  const useAuto = needsWarehouse && configured

  // ---- carrier autocomplete ----
  const onCityInput = (value: string) => {
    setV((s) => ({ ...s, city: value, branch: '' }))
    setCityRef(null)
    setBranches([])
    setBranchRef(null)
    branchSeq.current++
    const seq = ++citySeq.current
    if (!configured || normalizeShippingQuery(value).length < MIN_CITY_QUERY) {
      setCitySugg([])
      return
    }
    fetch(`/api/shipping/cities?provider=${provider}&q=${encodeURIComponent(value.trim())}`, {
      cache: 'no-store',
    })
      .then((r) => r.json() as Promise<{ cities: ShippingCity[] }>)
      .then((d) => {
        if (seq === citySeq.current) setCitySugg(d.cities)
      })
      .catch(() => {
        if (seq === citySeq.current) setCitySugg([])
      })
  }
  // Branch search is server-side (number «12»/«№12», address words); an empty
  // query lists the first branches in number order. Late answers are dropped.
  // «на поштомат» lists parcel lockers only, «на відділення» everything else
  // (owner 08.12, walk 19a); Delivery has no lockers.
  const loadBranches = (city: string, q: string, type: typeof npType = npType) => {
    const seq = ++branchSeq.current
    const kind = delivery === 'np' && type === 'locker' ? 'postomat' : 'branch'
    fetch(
      `/api/shipping/warehouses?provider=${provider}&city=${encodeURIComponent(city)}` +
        `&q=${encodeURIComponent(q.trim())}&kind=${kind}`,
      { cache: 'no-store' },
    )
      .then((r) => r.json() as Promise<{ warehouses: ShippingWarehouse[] }>)
      .then((d) => {
        if (seq === branchSeq.current) setBranches(d.warehouses)
      })
      .catch(() => {
        if (seq === branchSeq.current) setBranches([])
      })
  }
  const pickCity = (c: ShippingCity) => {
    citySeq.current++ // drop answers still in flight for the typed text
    setV((s) => ({ ...s, city: c.name, branch: '' }))
    setCityRef(c.ref)
    setBranchRef(null)
    setCitySugg([])
    setErrs((e) => ({ ...e, city: false }))
    if (useAuto) loadBranches(c.ref, '')
  }
  const onBranchInput = (value: string) => {
    setV((s) => ({ ...s, branch: value }))
    setBranchRef(null)
    setErrs((e) => ({ ...e, branch: false }))
    if (cityRef) loadBranches(cityRef, value)
  }
  const pickBranch = (w: ShippingWarehouse) => {
    branchSeq.current++
    setV((s) => ({ ...s, branch: w.name }))
    setBranchRef(w.ref)
    setBranches([])
    setErrs((e) => ({ ...e, branch: false }))
  }

  // ---- pickup default = where most parts are (ADR 004) ----
  const counts: Record<string, number> = {}
  for (const it of validItems) {
    const pt = pickupPoints.find((p) => p.city === it.city)
    if (pt) counts[String(pt.id)] = (counts[String(pt.id)] ?? 0) + 1
  }
  const majority = pickupMajority(
    counts,
    pickupPoints.map((p) => String(p.id)),
  )
  const selectedPt = pickPt ?? (majority != null ? Number(majority) : (pickupPoints[0]?.id ?? null))

  // ---- analytics on selection ----
  const selectDelivery = (d: Delivery) => {
    // City / point refs belong to one carrier: a Nova Poshta pick is not a
    // Delivery pick (owner 10.12 — the point is chosen from that carrier's list).
    if (d !== 'pickup' && lastCarrier.current !== d) {
      lastCarrier.current = d
      citySeq.current++
      branchSeq.current++
      setV((s) => ({ ...s, city: '', branch: '' }))
      setCityRef(null)
      setBranchRef(null)
      setCitySugg([])
      setBranches([])
    }
    setDelivery(d)
    setErrs((e) => ({ ...e, city: false, branch: false }))
    if (shipFired.current !== d) {
      shipFired.current = d
      trackAddShippingInfo(validItems.map(toEvent), d)
    }
  }
  const selectPay = (p: Payment) => {
    setPay(p)
    if (payFired.current !== p) {
      payFired.current = p
      trackAddPaymentInfo(validItems.map(toEvent), p)
    }
  }

  // ---- validation ----
  const door = delivery === 'np' && npType === 'door'
  const phoneDigits = v.phone.replace(/\D/g, '')
  const missing = useCallback((): string[] => {
    const m: string[] = []
    if (!v.name.trim()) m.push('name')
    if (!isPhoneComplete(phoneDigits)) m.push('phone')
    // Delivery point picked from the carrier list (owner 10.12) — same rule as placeOrder.
    const isDoor = delivery === 'np' && npType === 'door'
    m.push(
      ...deliveryFieldErrors({
        type: delivery,
        kind: delivery === 'np' ? npType : undefined,
        city: post ? v.city : undefined,
        cityRef: post ? cityRef : undefined,
        branch: post ? (isDoor ? v.door : v.branch) : undefined,
        branchRef: post && !isDoor ? branchRef : undefined,
      }),
    )
    if (!agree) m.push('agree')
    return m
  }, [v, phoneDigits, post, delivery, npType, cityRef, branchRef, agree])

  const belowMin = subtotal < minOrder
  const valid = validItems.length > 0 && !belowMin && missing().length === 0

  const onSubmit = async () => {
    if (submitting) return
    const miss = missing()
    if (miss.length || belowMin || !validItems.length) {
      const errMap: Record<string, boolean> = {}
      miss.forEach((k) => (errMap[k] = true))
      setErrs(errMap)
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    if (!idemKey.current) idemKey.current = crypto.randomUUID()
    try {
      const res = await placeOrder({
        idempotencyKey: idemKey.current,
        items: validItems.map((it) => ({ sku: it.sku, qty: it.qty })),
        customer: {
          name: v.name,
          phone: phoneE164(phoneDigits),
          email: v.email.trim() || undefined,
        },
        delivery: {
          type: delivery,
          kind: delivery === 'np' ? npType : undefined,
          city: post ? v.city : undefined,
          cityRef: cityRef ?? undefined,
          branch: post ? (door ? v.door : v.branch) : undefined,
          // Ref of the branch picked from the autocomplete → KeyCRM warehouse_ref
          // (stage 6); required for branch / locker / Delivery (owner 10.12).
          branchRef: post && !door ? (branchRef ?? undefined) : undefined,
          pointId: delivery === 'pickup' && selectedPt != null ? selectedPt : undefined,
        },
        payment: effPay,
        comment: v.comment.trim() || undefined,
        locale,
      })
      if (res.ok) {
        trackPurchase(res.number, validItems.map(toEvent))
        validItems.forEach((it) => cartRemove(it.sku))
        // Full card payment with a live monoPay invoice → the monobank page.
        // Otherwise the order-accepted page (which carries any payment fallback).
        if (res.payUrl) {
          window.location.assign(res.payUrl)
          return
        }
        router.push(`${prefix}/order/${res.number}`)
        return
      }
      if (res.error === 'sold') {
        const gone = new Set(res.soldSkus)
        setStatus((s) => ({ ...s, ...Object.fromEntries([...gone].map((sku) => [sku, 'sold'])) }))
        setSubmitError(dict.soldRemoved)
      } else if (res.error === 'invalid' && res.fields?.includes('payment')) {
        // Payment method no longer offered for this cart (server check).
        setSubmitError(dict.orderError)
      } else if (res.error === 'invalid' && res.fields?.length) {
        // Server-side delivery check (owner 10.12) → the same field hint.
        const flagged = res.fields
        setErrs((e) => ({ ...e, ...Object.fromEntries(flagged.map((f) => [f, true])) }))
      } else {
        setSubmitError(dict.orderError)
      }
    } catch {
      setSubmitError(dict.orderError)
    } finally {
      setSubmitting(false)
    }
  }

  const empty = items.length === 0

  if (empty) {
    return (
      <main className="dls-co dls-co--empty">
        <Container>
          <div className="dls-co__emptyBox">
            <p className="dls-co__emptyTitle">{dict.empty}</p>
            <p className="dls-co__emptyText">{dict.emptyLead}</p>
            <a href={`${prefix}/catalog`} className="dls-co__emptyBtn dls-fill">
              {dict.backToCatalog}
            </a>
          </div>
        </Container>
      </main>
    )
  }

  const field = (key: 'name' | 'phone' | 'email' | 'comment' | 'city' | 'branch') => ({
    value: v[key],
    error: !!errs[key],
    onChange: (val: string) => {
      setV((s) => ({ ...s, [key]: val }))
      setErrs((e) => ({ ...e, [key]: false }))
      setSubmitError(null)
    },
  })

  const shipText = post ? dict.byCarrier : freeLabel
  const parts = (n: number) => pluralUk(n, dict.partsOne, dict.partsFew, dict.partsMany)

  const summary = (
    <div className="dls-co__sumInner">
      <div className="dls-co__sumDivider" />
      {validItems.length === 0 ? <p className="dls-co__sumEmpty">{dict.empty}</p> : null}
      {items.map((it) => {
        const gone = availOf(it.sku) !== 'in_stock'
        return (
          <div key={it.sku} className="dls-co__sumItem" data-gone={gone ? 'true' : 'false'}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={productImageSrc(it.photo).src} alt="" className="dls-co__sumThumb" />
            <div className="dls-co__sumBody">
              <p className="dls-co__sumName">{it.name}</p>
              <p className="dls-co__sumSku">
                {dict.article} {it.sku}
              </p>
              {it.donor ? <p className="dls-co__sumDonor">{it.donor}</p> : null}
              {gone ? (
                <p className="dls-co__sumGone">{dict.soldRemoved}</p>
              ) : it.city ? (
                <p className="dls-co__sumStock">
                  <span className="dls-co__dot" aria-hidden="true" />
                  {dict.inStock}, {it.city}
                </p>
              ) : null}
              <button
                type="button"
                className="dls-co__sumRemove"
                onClick={() => cartRemove(it.sku)}
              >
                {dict.remove}
              </button>
            </div>
            <span className="dls-co__sumPrice">{uah(it.price * it.qty)}</span>
          </div>
        )
      })}
      <div className="dls-co__sumRows">
        <div className="dls-co__sumRow">
          <span>{dict.rowItems}</span>
          <span>{uah(subtotal)}</span>
        </div>
        <div className="dls-co__sumRow">
          <span>{dict.rowDelivery}</span>
          <span>{shipText}</span>
        </div>
        {effPay === 'prepayment' && prepayment.amount ? (
          <div className="dls-co__sumRow">
            <span>{dict.rowPrepay}</span>
            <span>{uah(prepayment.amount)}</span>
          </div>
        ) : null}
      </div>
      <div className="dls-co__sumTotal">
        <span>{dict.total}</span>
        <span className="dls-co__sumTotalVal">{uah(subtotal)}</span>
      </div>
    </div>
  )

  const confirm = (place: 'aside' | 'form') => (
    <div className={`dls-co__confirm dls-co__confirm--${place}`}>
      {place === 'aside' ? (
        <button
          type="button"
          className="dls-co__cta"
          onClick={onSubmit}
          disabled={submitting}
          aria-disabled={!valid}
        >
          {dict.submit}
        </button>
      ) : null}
      <label className="dls-co__agree">
        <input
          type="checkbox"
          checked={agree}
          onChange={() => {
            setAgree((a) => !a)
            setErrs((e) => ({ ...e, agree: false }))
          }}
        />
        <span className="dls-co__agreeBox" data-on={agree ? 'true' : 'false'} aria-hidden="true">
          <CheckGlyph />
        </span>
        <span>
          {dict.agreePre}{' '}
          <a href={`${prefix}/oferta`} className="dls-co__agreeLink">
            {dict.agreeTerms}
          </a>{' '}
          {dict.agreeAnd}{' '}
          <a href={`${prefix}/policy`} className="dls-co__agreeLink">
            {dict.agreePrivacy}
          </a>
        </span>
      </label>
      {errs.agree ? <p className="dls-co__err dls-co__err--agree">{dict.agreeError}</p> : null}
      {submitError ? (
        <p className="dls-co__err" role="status">
          {submitError}
        </p>
      ) : null}
      <div className="dls-co__trust">
        <TrustRow text={dict.trust1} />
        <TrustRow text={dict.trust2} />
        <TrustRow text={dict.trust3} />
      </div>
    </div>
  )

  return (
    <main className="dls-co" data-screen="checkout">
      <Container className="dls-co__grid">
        <form
          className="dls-co__form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void onSubmit()
          }}
        >
          {/* Contacts */}
          <section className="dls-co__section" aria-labelledby="co-contacts">
            <h2 id="co-contacts" className="dls-co__h2">
              {dict.contacts}
            </h2>
            <Field
              id="co-name"
              label={`${dict.name}*`}
              autoComplete="name"
              {...field('name')}
              dict={dict}
            />
            <div className="dls-co__pair">
              {/* The shared PhoneField (owner 06.12) — this field was its reference. */}
              <PhoneField
                id="co-phone"
                label={`${dict.phone}*`}
                size="48"
                hint={dict.phoneHint}
                error={errs.phone ? dict.required : undefined}
                value={v.phone}
                onValueChange={(digits) => {
                  setV((s) => ({ ...s, phone: digits }))
                  setErrs((e) => ({ ...e, phone: false }))
                }}
              />
              <Field
                id="co-email"
                label={dict.email}
                type="email"
                autoComplete="email"
                {...field('email')}
                dict={dict}
                noError
              />
            </div>
          </section>

          {/* Delivery */}
          <section className="dls-co__section" aria-labelledby="co-delivery">
            <h2 id="co-delivery" className="dls-co__h2">
              {dict.delivery}
            </h2>
            <div role="radiogroup" aria-labelledby="co-delivery" className="dls-co__radios">
              {(['np', 'delivery', 'pickup'] as Delivery[]).map((key) => {
                const active = delivery === key
                const name =
                  key === 'np' ? dict.np : key === 'delivery' ? dict.deliveryCarrier : dict.pickup
                return (
                  <div key={key} className="dls-co__radioWrap">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className="dls-co__radio"
                      onClick={() => selectDelivery(key)}
                    >
                      <span
                        className="dls-co__dotRadio"
                        data-on={active ? 'true' : 'false'}
                        aria-hidden="true"
                      />
                      <span>{name}</span>
                    </button>
                    <div className="dls-co__panel" data-open={active ? 'true' : 'false'}>
                      <div className="dls-co__panelInner">
                        {active && key === 'np' ? (
                          <NpBlock
                            dict={dict}
                            npType={npType}
                            setNpType={(t) => {
                              setNpType(t)
                              setV((s) => ({ ...s, branch: '' }))
                              setBranchRef(null)
                              setBranches([])
                              branchSeq.current++
                              // the other type lists other points
                              if (t !== 'door' && cityRef && npConfigured) {
                                loadBranches(cityRef, '', t)
                              }
                            }}
                            cityValue={v.city}
                            cityError={!!errs.city}
                            onCityInput={onCityInput}
                            citySugg={citySugg}
                            pickCity={pickCity}
                            configured={npConfigured}
                            cityRef={cityRef}
                            branches={branches}
                            branchValue={v.branch}
                            branchError={!!errs.branch}
                            onBranchInput={onBranchInput}
                            pickBranch={pickBranch}
                            doorValue={v.door}
                            setDoor={(d) => {
                              setV((s) => ({ ...s, door: d }))
                              setErrs((e) => ({ ...e, branch: false }))
                            }}
                          />
                        ) : null}
                        {active && key === 'delivery' ? (
                          <CarrierBlock
                            dict={dict}
                            cityValue={v.city}
                            cityError={!!errs.city}
                            onCityInput={onCityInput}
                            citySugg={citySugg}
                            pickCity={pickCity}
                            configured={deliveryConfigured}
                            cityRef={cityRef}
                            branches={branches}
                            branchValue={v.branch}
                            branchError={!!errs.branch}
                            onBranchInput={onBranchInput}
                            pickBranch={pickBranch}
                          />
                        ) : null}
                        {active && key === 'pickup' ? (
                          <PickupBlock
                            dict={dict}
                            points={pickupPoints}
                            counts={counts}
                            selected={selectedPt}
                            onSelect={setPickPt}
                            parts={parts}
                          />
                        ) : null}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* Payment */}
          <section className="dls-co__section" aria-labelledby="co-payment">
            <h2 id="co-payment" className="dls-co__h2">
              {dict.payment}
            </h2>
            {hasBulky ? <p className="dls-co__hint">{dict.payBulkyNote}</p> : null}
            <div
              role="radiogroup"
              aria-labelledby="co-payment"
              className="dls-co__radios dls-co__radios--pay"
            >
              {methods.cod ? (
                <PayRadio
                  active={effPay === 'cod'}
                  name={dict.payCod}
                  cond={dict.payCodCond}
                  onSelect={() => selectPay('cod')}
                />
              ) : null}
              {methods.account ? (
                <PayRadio
                  active={effPay === 'account'}
                  name={hasBulky ? dict.payAccountFull : dict.payAccount}
                  cond={dict.payAccountCond}
                  onSelect={() => selectPay('account')}
                />
              ) : null}
              {methods.prepayment ? (
                <PayRadio
                  active={effPay === 'prepayment'}
                  name={payPrepayName}
                  cond={dict.payPrepayCond}
                  onSelect={() => selectPay('prepayment')}
                />
              ) : null}
              {methods.card ? (
                <PayRadio
                  active={effPay === 'card'}
                  name={hasBulky ? dict.payCardFull : dict.payCard}
                  cond={dict.payCardCond}
                  onSelect={() => selectPay('card')}
                />
              ) : null}
            </div>
          </section>

          {/* Comment */}
          <section className="dls-co__section" aria-labelledby="co-comment">
            <h2 id="co-comment" className="dls-co__h2">
              {dict.comment}
            </h2>
            <Field
              id="co-comment-f"
              label={dict.commentPlaceholder}
              textarea
              {...field('comment')}
              dict={dict}
              noError
            />
          </section>

          {confirm('form')}
        </form>

        <aside className="dls-co__aside" aria-label={dict.summary}>
          <button
            type="button"
            className="dls-co__sumToggle"
            aria-expanded={sumOpen}
            onClick={() => setSumOpen((o) => !o)}
          >
            <span className="dls-co__sumTitle">{dict.summary}</span>
            <span className="dls-co__sumCount">({validItems.length})</span>
            <span className="dls-co__sumToggleTotal">{uah(subtotal)}</span>
            <span
              className="dls-co__chev"
              data-open={sumOpen ? 'true' : 'false'}
              aria-hidden="true"
            >
              <ChevronGlyph />
            </span>
          </button>
          <h2 className="dls-co__sumH2">
            {dict.summary} <span className="dls-co__sumCount">({validItems.length})</span>
          </h2>
          <div className="dls-co__sumCollapse" data-open={sumOpen ? 'true' : 'false'}>
            {summary}
          </div>
          {confirm('aside')}
        </aside>
      </Container>

      {/* mobile sticky submit */}
      <div className="dls-co__bar">
        <button
          type="button"
          className="dls-co__cta"
          onClick={onSubmit}
          disabled={submitting}
          aria-disabled={!valid}
        >
          {dict.submit}
        </button>
      </div>
    </main>
  )
}

// ---------------------------------------------------------------- sub-blocks

function Field({
  id,
  label,
  value,
  onChange,
  error,
  type = 'text',
  autoComplete,
  textarea = false,
  noError = false,
  dict,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  error?: boolean
  type?: string
  autoComplete?: string
  textarea?: boolean
  noError?: boolean
  dict: CheckoutDict
}) {
  const [focus, setFocus] = useState(false)
  const up = focus || !!value
  return (
    <div className="dls-co__field">
      <div
        className="dls-co__inputBox"
        data-area={textarea ? 'true' : 'false'}
        data-focus={focus ? 'true' : 'false'}
        data-error={error ? 'true' : 'false'}
      >
        <label htmlFor={id} className="dls-co__label" data-up={up ? 'true' : 'false'}>
          {label}
        </label>
        {textarea ? (
          <textarea
            id={id}
            rows={3}
            className="dls-co__input dls-co__input--area"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
          />
        ) : (
          <input
            id={id}
            type={type}
            autoComplete={autoComplete}
            className="dls-co__input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
          />
        )}
      </div>
      {!noError && error ? <p className="dls-co__err">{dict.required}</p> : null}
    </div>
  )
}

type ComboOption = { ref: string; name: string; area?: string }

/**
 * Carrier combobox (city, and branch since owner 08.12): typed text + a list of
 * server answers, arrows/Enter/Escape. One look and behaviour for both fields.
 */
function ComboField<T extends ComboOption>({
  id,
  label,
  dict,
  value,
  error,
  onInput,
  sugg,
  pick,
}: {
  id: string
  label: string
  dict: CheckoutDict
  value: string
  error: boolean
  onInput: (v: string) => void
  sugg: T[]
  pick: (c: T) => void
}) {
  const [focus, setFocus] = useState(false)
  const [active, setActive] = useState(-1)
  const [dismissed, setDismissed] = useState(false)
  const up = focus || !!value
  const open = focus && sugg.length > 0 && !dismissed
  const listRef = useRef<HTMLUListElement>(null)
  // Keep the arrow-key row inside the list's visible part (walk 19). Only the
  // list scrolls — not the page (no scrollIntoView).
  useEffect(() => {
    const list = listRef.current
    const row = list?.children[active] as HTMLElement | undefined
    if (!list || !row) return
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
    }
  }, [active, open])
  return (
    <div className="dls-co__field dls-co__combo">
      <div
        className="dls-co__inputBox"
        data-focus={focus ? 'true' : 'false'}
        data-error={error ? 'true' : 'false'}
      >
        <label htmlFor={id} className="dls-co__label" data-up={up ? 'true' : 'false'}>
          {label}
        </label>
        <input
          id={id}
          autoComplete="off"
          role="combobox"
          aria-controls={`${id}-list`}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
          className="dls-co__input"
          value={value}
          onChange={(e) => {
            setDismissed(false)
            setActive(-1) // a new query invalidates the keyboard highlight
            onInput(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              if (!open) {
                setDismissed(false)
                return
              }
              e.preventDefault()
              setActive((i) => Math.min(i + 1, sugg.length - 1))
            } else if (e.key === 'ArrowUp') {
              if (!open) return
              e.preventDefault()
              setActive((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Enter') {
              if (open && active >= 0 && active < sugg.length) {
                e.preventDefault() // choose the option, don't submit the form
                pick(sugg[active])
              }
            } else if (e.key === 'Escape') {
              if (open) {
                e.preventDefault()
                setDismissed(true)
                setActive(-1)
              }
            }
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 120)}
        />
      </div>
      {open ? (
        <ul ref={listRef} id={`${id}-list`} role="listbox" className="dls-co__listbox">
          {sugg.map((c, i) => (
            <li key={c.ref} id={`${id}-opt-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                data-active={i === active ? 'true' : undefined}
                onMouseDown={() => pick(c)}
                onMouseEnter={() => setActive(i)}
              >
                {c.name}
                {c.area ? <span className="dls-co__suggArea"> · {c.area}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="dls-co__err">{dict.required}</p> : null}
    </div>
  )
}

/** Branch field — the carrier combobox once a city is picked, else plain text. */
function BranchField({
  dict,
  label,
  value,
  error,
  onInput,
  pick,
  branches,
  autocomplete,
}: {
  dict: CheckoutDict
  label: string
  value: string
  error: boolean
  onInput: (v: string) => void
  pick: (w: ShippingWarehouse) => void
  branches: ShippingWarehouse[]
  autocomplete: boolean
}) {
  if (autocomplete) {
    return (
      <ComboField
        id="co-branch"
        label={`${label}*`}
        dict={dict}
        value={value}
        error={error}
        onInput={onInput}
        sugg={branches}
        pick={pick}
      />
    )
  }
  return (
    <Field
      id="co-branch"
      label={`${label}*`}
      value={value}
      onChange={onInput}
      error={error}
      dict={dict}
    />
  )
}

function NpBlock(props: {
  dict: CheckoutDict
  npType: 'branch' | 'door' | 'locker'
  setNpType: (t: 'branch' | 'door' | 'locker') => void
  cityValue: string
  cityError: boolean
  onCityInput: (v: string) => void
  citySugg: ShippingCity[]
  pickCity: (c: ShippingCity) => void
  configured: boolean
  cityRef: string | null
  branches: ShippingWarehouse[]
  branchValue: string
  branchError: boolean
  onBranchInput: (v: string) => void
  pickBranch: (w: ShippingWarehouse) => void
  doorValue: string
  setDoor: (d: string) => void
}) {
  const { dict } = props
  const types: { k: 'branch' | 'door' | 'locker'; label: string }[] = [
    { k: 'branch', label: dict.typeBranch },
    { k: 'door', label: dict.typeDoor },
    { k: 'locker', label: dict.typeLocker },
  ]
  return (
    <div className="dls-co__np">
      <h3 className="dls-co__h3">{dict.npAddress}</h3>
      <div className="dls-co__field">
        <div className="dls-co__inputBox dls-co__inputBox--select dls-co__inputBox--plain">
          <select
            aria-label={dict.npAddress}
            className="dls-co__input dls-co__input--select"
            value={props.npType}
            onChange={(e) => props.setNpType(e.target.value as 'branch' | 'door' | 'locker')}
          >
            {types.map((t) => (
              <option key={t.k} value={t.k}>
                {t.label}
              </option>
            ))}
          </select>
          <span className="dls-co__selChev" aria-hidden="true">
            <ChevronGlyph />
          </span>
        </div>
      </div>
      <ComboField
        id="co-city"
        label={`${dict.city}*`}
        dict={dict}
        value={props.cityValue}
        error={props.cityError}
        onInput={props.onCityInput}
        sugg={props.citySugg}
        pick={props.pickCity}
      />
      {props.npType === 'door' ? (
        <Field
          id="co-door"
          label={dict.doorPlaceholder}
          value={props.doorValue}
          onChange={props.setDoor}
          error={props.branchError}
          dict={dict}
        />
      ) : (
        <BranchField
          dict={dict}
          label={props.npType === 'locker' ? dict.chooseLocker : dict.branch}
          value={props.branchValue}
          error={props.branchError}
          onInput={props.onBranchInput}
          pick={props.pickBranch}
          branches={props.branches}
          autocomplete={props.configured && !!props.cityRef}
        />
      )}
    </div>
  )
}

function CarrierBlock(props: {
  dict: CheckoutDict
  cityValue: string
  cityError: boolean
  onCityInput: (v: string) => void
  citySugg: ShippingCity[]
  pickCity: (c: ShippingCity) => void
  configured: boolean
  cityRef: string | null
  branches: ShippingWarehouse[]
  branchValue: string
  branchError: boolean
  onBranchInput: (v: string) => void
  pickBranch: (w: ShippingWarehouse) => void
}) {
  const { dict } = props
  return (
    <div className="dls-co__pair dls-co__pair--carrier">
      <ComboField
        id="co-city"
        label={`${dict.city}*`}
        dict={dict}
        value={props.cityValue}
        error={props.cityError}
        onInput={props.onCityInput}
        sugg={props.citySugg}
        pick={props.pickCity}
      />
      <BranchField
        dict={dict}
        label={dict.branch}
        value={props.branchValue}
        error={props.branchError}
        onInput={props.onBranchInput}
        pick={props.pickBranch}
        branches={props.branches}
        autocomplete={props.configured && !!props.cityRef}
      />
    </div>
  )
}

function PickupBlock({
  dict,
  points,
  counts,
  selected,
  onSelect,
  parts,
}: {
  dict: CheckoutDict
  points: PickupPoint[]
  counts: Record<string, number>
  selected: number | null
  onSelect: (id: number) => void
  parts: (n: number) => string
}) {
  // One operating point → no choice to make (owner 01.12): show it as a static
  // line, not a radio. The parent still passes its id as the order's pickup.
  if (points.length <= 1) {
    const p = points[0]
    if (!p) return null
    return (
      <div className="dls-co__pickup dls-co__pickup--single">
        <p className="dls-co__pickText">
          <span className="dls-co__pickCity">{p.city}</span>
          <span className="dls-co__pickMeta">
            {' · '}
            {p.address}
            {p.hours ? `\n${p.hours}` : ''}
          </span>
        </p>
      </div>
    )
  }

  return (
    <div className="dls-co__pickup" role="radiogroup" aria-label={dict.pickup}>
      {points.map((p) => {
        const on = p.id === selected
        const away = points.filter((o) => o.id !== p.id && (counts[String(o.id)] ?? 0) > 0)
        const note =
          on && away.length > 0
            ? `${away
                .map(
                  (o) =>
                    `${counts[String(o.id)]} ${parts(counts[String(o.id)] ?? 0)} ${dict.pickupAt} ${o.city}`,
                )
                .join(', ')} — ${dict.pickupNoteTail}`
            : ''
        return (
          <div key={p.id} className="dls-co__pickItem">
            <button
              type="button"
              role="radio"
              aria-checked={on}
              className="dls-co__pickBtn"
              onClick={() => onSelect(p.id)}
            >
              <span
                className="dls-co__dotRadio dls-co__dotRadio--sm"
                data-on={on ? 'true' : 'false'}
                aria-hidden="true"
              />
              <span className="dls-co__pickText">
                <span className="dls-co__pickCity">{p.city}</span>
                <span className="dls-co__pickMeta">
                  {' · '}
                  {p.address}
                  {p.hours ? `\n${p.hours}` : ''}
                </span>
              </span>
            </button>
            {note ? (
              <p role="status" className="dls-co__pickNote">
                {note}
              </p>
            ) : null}
          </div>
        )
      })}
      <p className="dls-co__pickHint">{dict.pickupHint}</p>
    </div>
  )
}

function PayRadio({
  active,
  name,
  cond,
  onSelect,
}: {
  active: boolean
  name: string
  cond: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      className="dls-co__payRadio"
      onClick={onSelect}
    >
      <span className="dls-co__dotRadio" data-on={active ? 'true' : 'false'} aria-hidden="true" />
      <span className="dls-co__payText">
        <span className="dls-co__payName">{name}</span>
        <span className="dls-co__payCond">{cond}</span>
      </span>
    </button>
  )
}

function TrustRow({ text }: { text: string }) {
  return (
    <span className="dls-co__trustRow">
      <svg
        viewBox="0 0 24 24"
        width={16}
        height={16}
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 6 9 17l-5-5" />
      </svg>
      {text}
    </span>
  )
}

function CheckGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

function ChevronGlyph() {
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
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}
