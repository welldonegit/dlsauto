'use client'

import { useSyncExternalStore } from 'react'

import { clampQty, subtotal } from '@/lib/cartRules'

/**
 * Cart store (DEV_CONTEXT §5, PROJECT_CONTEXT §3). Like the wishlist, the cart
 * lives entirely in the browser — a versioned localStorage payload that expires
 * 7 days after the last change. It drives the header counter, the cart drawer
 * (DLSCart) and the checkout summary. Each line is one part (parts are single
 * units, Р19); `qty` is only ever > 1 when a part's available quantity is > 1,
 * capped at `maxQty`. Availability and price are authoritative on the server and
 * re-checked when the drawer / checkout open (prompt §А) — the snapshot stored
 * here is for instant render, not the source of truth for the order.
 *
 * SSR renders the empty snapshot (no localStorage), matching the first client
 * paint, so there is no hydration mismatch. Writes sync across tabs via the
 * `storage` event. Open/close of the drawer is a separate window event so any
 * component (header, "В кошик") can trigger it without provider wiring.
 */

const KEY = 'dls_cart'
const SCHEMA_VERSION = 1
const TTL_MS = 7 * 24 * 60 * 60 * 1000

export type CartItem = {
  /** SKU — the stable key everywhere (= ProductCardData.id). */
  sku: string
  name: string
  /** Donor/model label ("Ford Ranger 2006–2012"). */
  donor: string
  /** Category name — GA4 `item_category` (polish 2; absent in older carts). */
  category?: string | null
  /** First OEM, or null (then the SKU is shown). */
  oem: string | null
  /** Unit price snapshot; refreshed to the server value on re-check. */
  price: number
  photo: string | null
  /** Pickup-point / city name ("Запоріжжя") for the per-item city line. */
  city: string
  qty: number
  /** Available quantity at add-time; refreshed on re-check (cap for the stepper). */
  maxQty: number
  addedAt: number
}

type Stored = { v: number; items: CartItem[]; ts: number }

const listeners = new Set<() => void>()
let items: CartItem[] | null = null
let version = 0

function parse(raw: string | null): CartItem[] {
  if (!raw) return []
  try {
    const data = JSON.parse(raw) as Partial<Stored>
    if (!data || data.v !== SCHEMA_VERSION || !Array.isArray(data.items)) return []
    // 7-day life: a cart untouched for longer is dropped on next load.
    if (typeof data.ts === 'number' && Date.now() - data.ts > TTL_MS) return []
    return data.items.filter(
      (it): it is CartItem => !!it && typeof it.sku === 'string' && typeof it.price === 'number',
    )
  } catch {
    return []
  }
}

function load(): CartItem[] {
  if (items) return items
  try {
    items = parse(typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null)
  } catch {
    items = []
  }
  return items
}

function persist() {
  const payload: Stored = { v: SCHEMA_VERSION, items: load(), ts: Date.now() }
  try {
    localStorage.setItem(KEY, JSON.stringify(payload))
  } catch {
    // storage unavailable (private mode) — keep the in-memory list
  }
  version += 1
  listeners.forEach((l) => l())
}

export function cartItems(): CartItem[] {
  return load().slice()
}

export function cartHas(sku: string): boolean {
  return load().some((it) => it.sku === sku)
}

/** Number of lines (parts are single units; matches the export's "(N)"). */
export function cartCount(): number {
  return load().length
}

/** Sum of price × qty over the given lines (all lines by default). */
export function cartTotal(list: CartItem[] = load()): number {
  return subtotal(list)
}

/** Add one line (qty 1). No-op if already present — qty is changed via the stepper. */
export function cartAdd(item: Omit<CartItem, 'qty' | 'addedAt'> & { qty?: number }): boolean {
  const list = load()
  if (list.some((it) => it.sku === item.sku)) return false
  const qty = clampQty(item.qty ?? 1, item.maxQty || 1)
  items = [...list, { ...item, qty, addedAt: Date.now() }]
  persist()
  return true
}

export function cartRemove(sku: string): void {
  const list = load()
  const next = list.filter((it) => it.sku !== sku)
  if (next.length === list.length) return
  items = next
  persist()
}

/** Set a line's quantity, clamped to 1..maxQty. */
export function cartSetQty(sku: string, qty: number): void {
  const list = load()
  let changed = false
  items = list.map((it) => {
    if (it.sku !== sku) return it
    const next = clampQty(qty, it.maxQty || 1)
    if (next !== it.qty) changed = true
    return { ...it, qty: next }
  })
  if (changed) persist()
}

export function cartClear(): void {
  items = []
  persist()
}

/**
 * Refresh lines from the server re-check (price, available qty, city, name).
 * SKUs the server no longer returns as buyable are kept in the store so the
 * drawer can mark them "щойно забрали", but are clamped so they never count
 * toward the total; the caller decides what to drop. `patch` is keyed by SKU.
 */
export function cartApplyRecheck(
  patch: Record<string, { price?: number; maxQty?: number; name?: string; city?: string }>,
): void {
  const list = load()
  let changed = false
  items = list.map((it) => {
    const p = patch[it.sku]
    if (!p) return it
    const price = p.price ?? it.price
    const maxQty = p.maxQty ?? it.maxQty
    const qty = clampQty(it.qty, maxQty || 1)
    if (price !== it.price || maxQty !== it.maxQty || qty !== it.qty) changed = true
    return { ...it, price, maxQty, qty, name: p.name ?? it.name, city: p.city ?? it.city }
  })
  if (changed) persist()
}

// -------------------------------------------------------------- open / close
const OPEN_EVENT = 'dls:cart:open'
const CLOSE_EVENT = 'dls:cart:close'

export function openCart(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_EVENT))
}
export function closeCart(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CLOSE_EVENT))
}
export function onCartOpen(fn: () => void): () => void {
  window.addEventListener(OPEN_EVENT, fn)
  return () => window.removeEventListener(OPEN_EVENT, fn)
}
export function onCartClose(fn: () => void): () => void {
  window.addEventListener(CLOSE_EVENT, fn)
  return () => window.removeEventListener(CLOSE_EVENT, fn)
}

// -------------------------------------------------------------- hooks
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      items = null // reload from the other tab's write
      version += 1
      listeners.forEach((l) => l())
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** Reactive line count for the header badge. */
export function useCartCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => {
      void version
      return load().length
    },
    () => 0,
  )
}

/** Reactive cart contents for the drawer / checkout. */
export function useCartItems(): CartItem[] {
  return useSyncExternalStore(
    subscribe,
    () => {
      void version
      return load()
    },
    () => EMPTY as CartItem[],
  )
}

const EMPTY: CartItem[] = []
