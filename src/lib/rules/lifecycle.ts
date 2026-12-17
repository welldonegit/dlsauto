/**
 * Life cycle of a new product (batch 26, ARCH §2.2): draft → «Опублікувати» →
 * awaiting KeyCRM → opened by the site. Pure rules; the writes are in
 * `src/lib/product-import/publish.ts` and the KeyCRM stock rule.
 */
import type { Lifecycle } from './availability'

/**
 * Request-context flag of the site's own life-cycle writes (publish, return to
 * draft). Without it the Products hook keeps the stored life cycle on update —
 * an admin form opened earlier never puts it back.
 */
export const LIFECYCLE_WRITE = 'lifecycleWrite'

/** One photo of the import queue of the product. */
export type QueuedPhoto = {
  role: 'main' | 'extra' | 'defect'
  state: 'queued' | 'processing' | 'done' | 'error'
  mediaId: number | null
}

export type PublishCheck = { ok: true } | { ok: false; reason: string }

/**
 * May this product be published now (prompt 26.3 п. 3)? A draft, every import
 * photo of it processed (errors of extra photos do not block), the main photo
 * processed successfully. When the imported main photo failed, a main photo
 * added in the card by hand (not one of the import's) takes its place. A
 * product with no photos at all — none in the card and none in the import
 * queue — may be published too (owner 17.12): the site shows the placeholder,
 * as for the old products without a photo. Import photos that are still
 * processing or failed keep blocking.
 */
export function publishCheck(p: {
  lifecycle: Lifecycle | null | undefined
  /** `photos[]` of the card, in order (first = main). */
  photos: number[]
  queue: QueuedPhoto[]
}): PublishCheck {
  if (p.lifecycle !== 'draft') return { ok: false, reason: 'Не чернетка.' }
  const pending = p.queue.filter((q) => q.state === 'queued' || q.state === 'processing')
  if (pending.length) {
    const done = p.queue.length - pending.length
    return { ok: false, reason: `Фото ще обробляються (${done} з ${p.queue.length}).` }
  }
  const main = p.photos[0]
  if (main == null && p.queue.length === 0) return { ok: true }
  if (main == null) return { ok: false, reason: 'Немає головного фото — додайте його в картці.' }
  const importMain = p.queue.find((q) => q.role === 'main')
  if (importMain?.state === 'error') {
    const imported = new Set(p.queue.map((q) => q.mediaId).filter((m): m is number => m != null))
    if (imported.has(main))
      return {
        ok: false,
        reason: 'Головне фото не оброблено — додайте головне фото в картці.',
      }
  }
  return { ok: true }
}
