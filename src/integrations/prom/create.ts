/**
 * Create a product from a Prom import record (STAGE_IMPORT, Р57–Р61): photos
 * downloaded from Prom into `media` (`prom-<promId>-<i>.<ext>`, found again on a
 * repeat), uk create + ru localized update, `receivedAt` left empty (Р61),
 * hidden while a review reason other than `no_photo` is open. Shared by
 * `import:prom` and `prom:sync` (new listings).
 */
import path from 'path'

import type { Payload } from 'payload'

import { hidesUntilReview } from '@/lib/rules'

import { PROM_IMPORT_CONTEXT } from './context'
import { linesToRichText } from './description'
import type { ImportRecord } from './records'

const PHOTO_CONCURRENCY = 3
const DEFAULT_WARRANTY_DAYS = 14

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

/** Reference ids the create needs: models by slug, part types by name, pickup point. */
export type ImportRefs = {
  modelId: Map<string, number>
  ptId: Map<string, number>
  pickupId: number | undefined
}

export async function loadImportRefs(payload: Payload): Promise<ImportRefs> {
  const modelId = new Map<string, number>()
  for (const m of (await payload.find({ collection: 'models', limit: 1000, depth: 0 })).docs) {
    modelId.set(m.slug as string, m.id as number)
  }
  const ptId = new Map<string, number>()
  for (const p of // The Prom markup names types in uk (STAGE_RU_3: name is localized).
  (await payload.find({ collection: 'part-types', locale: 'uk', limit: 1000, depth: 0 })).docs) {
    ptId.set(p.name as string, p.id as number)
  }
  const pickup = await payload.find({
    collection: 'pickup-points',
    where: { name: { like: 'Запор' } },
    limit: 1,
    depth: 0,
  })
  return { modelId, ptId, pickupId: pickup.docs[0]?.id as number | undefined }
}

/** Downloads Prom photos into `media` with a small concurrency pool + resume. */
export function photoDownloader(payload: Payload, log: (m: string) => void) {
  const mediaByName = new Map<string, number>()
  async function ensureMedia(
    url: string,
    promId: string,
    i: number,
    alt: string,
  ): Promise<number | null> {
    const ext = (path.extname(new URL(url).pathname) || '.jpg').toLowerCase()
    const name = `prom-${promId}-${i}${MIME[ext] ? ext : '.jpg'}`
    if (mediaByName.has(name)) return mediaByName.get(name)!
    const existing = await payload.find({
      collection: 'media',
      where: { filename: { equals: name } },
      limit: 1,
      depth: 0,
    })
    if (existing.docs[0]) {
      mediaByName.set(name, existing.docs[0].id as number)
      return existing.docs[0].id as number
    }
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      const created = await payload.create({
        collection: 'media',
        data: { alt },
        file: { data: buf, mimetype: MIME[ext] ?? 'image/jpeg', name, size: buf.length },
      })
      mediaByName.set(name, created.id as number)
      return created.id as number
    } catch (e) {
      log(`WARN photo failed ${promId} #${i}: ${(e as Error).message}`)
      return null
    }
  }
  return async function downloadPhotos(r: ImportRecord): Promise<number[]> {
    const ids: (number | null)[] = new Array(r.images.length).fill(null)
    let next = 0
    async function worker() {
      while (next < r.images.length) {
        const i = next++
        ids[i] = await ensureMedia(r.images[i], r.promId, i, r.nameUk)
      }
    }
    await Promise.all(Array.from({ length: Math.min(PHOTO_CONCURRENCY, r.images.length) }, worker))
    return ids.filter((x): x is number => x != null)
  }
}

/**
 * Create the product of a record (uk), then write its ru localized fields.
 * `sku: 'record'` — the record's temporary Prom article (`import:prom`, Р59);
 * `sku: 'auto'` — none sent, the product hook gives the next free article of the
 * model prefix (Р65, `prom:sync`).
 */
export async function createPromProduct(
  payload: Payload,
  r: ImportRecord,
  partType: number,
  refs: ImportRefs,
  photos: number[],
  opts: { sku: 'record' | 'auto' },
): Promise<{ id: number; sku: string; status: string }> {
  // Hidden only when a reason other than «no_photo» needs a human (client 02.12):
  // a part with no photo is published with the placeholder, still flagged.
  const status = hidesUntilReview(r.reasons) ? 'hidden' : r.baseStatus
  const { modelId } = refs

  const data: Record<string, unknown> = {
    ...(opts.sku === 'record' ? { sku: r.sku } : {}),
    promId: r.promId,
    name: r.nameUk,
    slug: r.slug,
    partType,
    ...(r.position ? { position: r.position } : {}),
    ...(r.modelSlug && modelId.get(r.modelSlug) ? { model: modelId.get(r.modelSlug) } : {}),
    ...(r.alsoFitsSlugs.length
      ? { alsoFits: r.alsoFitsSlugs.map((s) => modelId.get(s)).filter(Boolean) }
      : {}),
    ...(r.oem.length ? { oem: r.oem.map((number) => ({ number })) } : {}),
    ...(r.descUk.length ? { description: linesToRichText(r.descUk) } : {}),
    // Prom descriptions are chopped; the site builds the «Опис» from data. Keep
    // the imported text in the DB/search but hide it (owner 03.12).
    showDescription: false,
    conditionLabel: 'used',
    conditionText: r.conditionText,
    ...(r.isOriginal ? { isOriginal: r.isOriginal } : {}),
    ...(r.specs.length ? { specs: r.specs } : {}),
    ...(photos.length ? { photos } : {}),
    price: r.price,
    warrantyDays: DEFAULT_WARRANTY_DAYS,
    quantity: r.quantity,
    status,
    ...(refs.pickupId ? { pickupPoint: refs.pickupId } : {}),
    searchKeywords: r.searchUk,
    needsReview: r.needsReview,
    ...(r.needsReview ? { reviewReasons: r.reasons } : {}),
    // receivedAt stays empty (Р61) — imported parts are not "new". The create
    // hook would stamp «today»; PROM_IMPORT_CONTEXT tells it not to.
  }
  const doc = await payload.create({
    collection: 'products',
    data: data as never,
    context: PROM_IMPORT_CONTEXT,
  })
  // ru localized fields. Required localized fields (conditionText, specs
  // label/value) must be present on the ru write too — Payload validates the
  // written locale and does not fall back on write. specs rows must carry the
  // server-generated ids from the uk create, else Payload drops the uk rows.
  let specsRu: { id?: string | null; label: string; value: string }[] = r.specs
  if (r.specs.length) {
    const fresh = await payload.findByID({
      collection: 'products',
      id: doc.id as number,
      locale: 'uk',
    })
    const ids = (fresh.specs ?? []).map((row) => row.id)
    specsRu = r.specs.map((s, i) => ({ ...(ids[i] ? { id: ids[i] } : {}), ...s }))
  }
  await payload.update({
    collection: 'products',
    id: doc.id as number,
    locale: 'ru',
    data: {
      name: r.nameRu,
      conditionText: r.conditionText,
      searchKeywords: r.searchRu,
      ...(r.specs.length ? { specs: specsRu } : {}),
      ...(r.descRu.length ? { description: linesToRichText(r.descRu) } : {}),
    } as never,
  })
  return { id: doc.id as number, sku: doc.sku as string, status }
}
