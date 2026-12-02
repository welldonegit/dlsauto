'use client'

import { useSyncExternalStore } from 'react'

/**
 * Wishlist ("обране") — a tiny localStorage-backed store of product ids
 * (PROJECT_CONTEXT §3). Survives reloads, syncs across tabs via the `storage`
 * event, and drives both the heart on each ProductCard and the badge in the
 * header. Compare will get its own parallel store when the compare UI lands.
 *
 * Reads go through the React hooks so components re-render on change; writes are
 * `toggle`. SSR renders the empty snapshot (no localStorage), matching the first
 * client paint, so there is no hydration mismatch.
 */

const KEY = 'dls_wishlist'
const listeners = new Set<() => void>()
let ids: Set<string> | null = null
let version = 0

function load(): Set<string> {
  if (ids) return ids
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    ids = new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    ids = new Set()
  }
  return ids
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify([...load()]))
  } catch {
    // storage unavailable (private mode) — keep the in-memory set
  }
  version += 1
  listeners.forEach((l) => l())
}

export function wishlistHas(id: string): boolean {
  return load().has(id)
}

export function wishlistToggle(id: string): boolean {
  const set = load()
  const next = !set.has(id)
  if (next) set.add(id)
  else set.delete(id)
  persist()
  return next
}

/** All wishlisted ids (for the «Обране» page). */
export function wishlistItems(): string[] {
  return [...load()]
}

/** Explicit add/remove — used by the «Обране» remove + undo. */
export function wishlistSet(id: string, on: boolean): void {
  const set = load()
  if (on) set.add(id)
  else set.delete(id)
  persist()
}

/** Clear the whole wishlist («Очистити список»). */
export function wishlistClear(): void {
  load().clear()
  persist()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      ids = null // force reload from the other tab's write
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

/** Reactive membership for one product (the heart on its card). */
export function useWishlisted(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => load().has(id),
    () => false,
  )
}

const EMPTY_IDS: ReadonlySet<string> = new Set<string>()
let idsSnapshot: ReadonlySet<string> = EMPTY_IDS
let idsSnapshotVersion = -1
/** Stable snapshot of the id set, rebuilt only when the store mutates, so
 * `useSyncExternalStore` sees a constant reference between unrelated renders. */
function readIds(): ReadonlySet<string> {
  if (idsSnapshotVersion !== version) {
    idsSnapshot = new Set(load())
    idsSnapshotVersion = version
  }
  return idsSnapshot
}

/** Reactive set of all wishlisted ids — lets the «Обране» page drop a card the
 * moment its ProductCard heart removes it (same-tab writes notify via `subscribe`). */
export function useWishlistIds(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, readIds, () => EMPTY_IDS)
}

/** Reactive count for the header badge. */
export function useWishlistCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => {
      void version // tie the snapshot to the mutation counter
      return load().size
    },
    () => 0,
  )
}
