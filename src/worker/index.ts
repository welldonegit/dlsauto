import http from 'node:http'

import { assertRequiredEnv } from '@/lib/env-validate'
import { log } from '@/integrations/http'
import { isKeycrmEnabled } from '@/integrations/keycrm'
import { runLeadPhotoCleanup } from '@/worker/lead-photos'
import { runKeycrmNewProducts, runKeycrmOrderSync, runKeycrmReconcile } from '@/worker/keycrm'
import { requeueStaleChecks, runKeycrmChecks } from '@/worker/keycrm-checks'
import { PRICE_PAGE_MS, runKeycrmPricePage } from '@/worker/keycrm-prices'
import { PRICE_SYNC_MS, runPricePush } from '@/worker/price-sync'
import { isPriceFromKeycrm, isPromPricePush } from '@/lib/prices/config'
import { promApiConfig } from '@/integrations/prom/api'
import { runMonopayReconcile } from '@/worker/monopay-reconcile'
import {
  runProductImportCleanup,
  runProductImportPhotos,
  runProductImportTick,
} from '@/worker/product-import'
import { runTelegramCleanupTick, runTelegramOutboxTick } from '@/worker/telegram'
import { isRuAutoEnabled, RU_AUTO_MS, runRuAuto } from '@/worker/ru-auto'
import { isTelegramEnabled, logTelegramDisabledOnce } from '@/integrations/telegram'

// Fail fast on missing DATABASE_URL / PAYLOAD_SECRET (deploy prep §5) before the
// scheduler touches the DB.
assertRequiredEnv()

const PORT = Number(process.env.WORKER_PORT ?? 3001)
const RECONCILE_INTERVAL_MS = Number(process.env.MONOPAY_RECONCILE_MS) || 5 * 60_000

// Minimal healthcheck endpoint for the container orchestrator.
const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ status: 'ok', role: 'worker', timestamp: new Date().toISOString() }))
    return
  }
  res.writeHead(404)
  res.end()
})

server.listen(PORT, () => {
  console.log(`[worker] healthcheck listening on :${PORT}`)
})

// Scheduler. The monoPay reconcile job (STAGE_MONOPAY §4) runs every 5 min over
// OUR DB; it calls monobank only as a fallback (no webhook > 10 min, ≤ 3 times
// per invoice) and releases expired reserves without any bank call. KeyCRM jobs
// (stage 6) are below; Prom polling and dictionary refresh — later. `void` + catch so a failed tick never crashes the worker.
let reconcileRunning = false
function tickReconcile(): void {
  if (reconcileRunning) return // never overlap ticks
  reconcileRunning = true
  void runMonopayReconcile()
    .catch((err) => log('monopay', 'error', `reconcile tick failed: ${String(err)}`))
    .finally(() => {
      reconcileRunning = false
    })
}

/** Run `job` unless its previous run is still going (ticks never overlap). */
function guarded(name: string, job: () => Promise<unknown>, scope = 'keycrm'): () => void {
  let running = false
  return () => {
    if (running) return
    running = true
    void job()
      .catch((err) => log(scope, 'error', `${name} tick failed: ${String(err)}`))
      .finally(() => {
        running = false
      })
  }
}

/** Kyiv calendar date + hour (nightly full reconcile at 03:00 local). */
function kyivNow(d = new Date()): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
}

// KeyCRM (stage 6 §6). Off (`KEYCRM_ENABLED` ≠ true) → the jobs return at once.
const KEYCRM_ORDER_SYNC_MS = 60_000
const KEYCRM_RECONCILE_MS = 30 * 60_000
const KEYCRM_NEW_PRODUCTS_MS = 10 * 60_000
let lastFullReconcile = ''
const tickOrderSync = guarded('order sync', () => runKeycrmOrderSync())
const tickNewProducts = guarded('new products', () => runKeycrmNewProducts())
// Prices from KeyCRM (Р92, STAGE_PRICE_SYNC_1): one `/offers` page every 20 s,
// a round ≈ 10 min; off unless PRICE_FROM_KEYCRM=true (and KeyCRM on).
const tickPrices = guarded('prices', () => runKeycrmPricePage())
// Prices to Prom (Р92): the `price-pushes` queue every 10 s; off unless
// PROM_PRICE_PUSH=true and PROM_API_TOKEN is set.
const tickPricePush = guarded('price push', () => runPricePush(), 'prom-prices')
const tickStock = guarded('stock reconcile', () => {
  const k = kyivNow()
  const full = k.hour === 3 && lastFullReconcile !== k.date
  if (full) lastFullReconcile = k.date
  return runKeycrmReconcile(full)
})

// «Звірити з KeyCRM» / «Прив'язати знайдені» / file «Не пов'язані» (batch 26.4):
// queued by the «Фіди» page, picked every 5 s; runs even with KeyCRM off (fails the task with a reason).
const KEYCRM_CHECKS_MS = 5_000
const tickKeycrmChecks = guarded('checks', () => runKeycrmChecks())

// Unattached lead photos (STAGE_FORMS_24B): hourly, so gone within two hours.
const LEAD_PHOTO_CLEANUP_MS = 60 * 60_000
let leadPhotoCleanupRunning = false
function tickLeadPhotoCleanup(): void {
  if (leadPhotoCleanupRunning) return
  leadPhotoCleanupRunning = true
  void runLeadPhotoCleanup()
    .catch((err) => log('leads', 'error', `lead photo clean-up failed: ${String(err)}`))
    .finally(() => {
      leadPhotoCleanupRunning = false
    })
}

// Telegram outbox (STAGE_TELEGRAM_NOTIFY_25): send every 15 s (paced inside),
// clean-up of sent/failed rows once a day.
const TELEGRAM_SEND_MS = 15_000
const TELEGRAM_CLEANUP_MS = 24 * 60 * 60_000
const tickTelegram = guarded('outbox', () => runTelegramOutboxTick(), 'telegram')
const tickTelegramCleanup = guarded('outbox clean-up', () => runTelegramCleanupTick(), 'telegram')

// «Імпорт товарів» (batch 26): check uploaded files, analyse and create every 5 s, clean-up hourly.
const IMPORT_CHECK_MS = 5_000
const IMPORT_CLEANUP_MS = 60 * 60_000
const tickImport = guarded('check', () => runProductImportTick(), 'import')
const tickImportCleanup = guarded('clean-up', () => runProductImportCleanup(), 'import')
// Photos of created drafts (26.2b): every 5 s, two at a time inside the job.
const tickImportPhotos = guarded('photos', () => runProductImportPhotos(), 'import')

// «ru-auto» (STAGE_RU_1): ru of products from uk by «Словник перекладу», every
// 10 min, behind RU_AUTO_ENABLED=true. A tick still running → skip with a line
// (the job also takes a DB lock shared with `apply:ru-products`).
let ruAutoRunning = false
function tickRuAuto(): void {
  if (ruAutoRunning) {
    log('ru-auto', 'info', 'skipped: the previous run is still going')
    return
  }
  ruAutoRunning = true
  void runRuAuto()
    .catch((err) => log('ru-auto', 'error', `tick failed: ${String(err)}`))
    .finally(() => {
      ruAutoRunning = false
    })
}

function startScheduler(): void {
  // First run shortly after boot (not at import/startup — §7), then every 5 min.
  setTimeout(tickReconcile, 30_000)
  setInterval(tickReconcile, RECONCILE_INTERVAL_MS)
  console.log(`[worker] scheduler started (monopay reconcile every ${RECONCILE_INTERVAL_MS}ms)`)

  setTimeout(tickOrderSync, 45_000)
  setInterval(tickOrderSync, KEYCRM_ORDER_SYNC_MS)
  setTimeout(tickNewProducts, 90_000)
  setInterval(tickNewProducts, KEYCRM_NEW_PRODUCTS_MS)
  setTimeout(tickStock, 120_000)
  // The 30-min tick also catches the 03:00 Kyiv hour for the nightly full pass.
  setInterval(tickStock, KEYCRM_RECONCILE_MS)
  setTimeout(tickPrices, 60_000)
  setInterval(tickPrices, PRICE_PAGE_MS)
  setTimeout(tickPricePush, 25_000)
  setInterval(tickPricePush, PRICE_SYNC_MS)
  setTimeout(tickLeadPhotoCleanup, 150_000)
  setInterval(tickLeadPhotoCleanup, LEAD_PHOTO_CLEANUP_MS)
  setTimeout(tickTelegram, 20_000)
  setInterval(tickTelegram, TELEGRAM_SEND_MS)
  setTimeout(tickTelegramCleanup, 5 * 60_000)
  setInterval(tickTelegramCleanup, TELEGRAM_CLEANUP_MS)
  void requeueStaleChecks()
    .catch((err) => log('keycrm', 'error', `checks requeue failed: ${String(err)}`))
    .finally(() => setInterval(tickKeycrmChecks, KEYCRM_CHECKS_MS))
  setTimeout(tickImport, 10_000)
  setInterval(tickImport, IMPORT_CHECK_MS)
  setTimeout(tickImportPhotos, 15_000)
  setInterval(tickImportPhotos, IMPORT_CHECK_MS)
  setTimeout(tickImportCleanup, 10 * 60_000)
  setInterval(tickImportCleanup, IMPORT_CLEANUP_MS)
  setTimeout(tickRuAuto, 3 * 60_000)
  setInterval(tickRuAuto, RU_AUTO_MS)
  console.log(
    `[worker] ru-auto ${isRuAutoEnabled() ? 'ON: every 10 min' : 'off (RU_AUTO_ENABLED≠true)'}`,
  )
  if (isTelegramEnabled()) console.log('[worker] telegram ON: outbox every 15 s, clean-up daily')
  else logTelegramDisabledOnce()
  console.log(
    `[worker] prices from KeyCRM ${isPriceFromKeycrm() && isKeycrmEnabled() ? 'ON: one page every 20 s' : 'off (PRICE_FROM_KEYCRM≠true or KeyCRM off)'}`,
  )
  console.log(
    `[worker] prices to Prom ${isPromPricePush() && promApiConfig() ? 'ON: queue every 10 s' : 'off (PROM_PRICE_PUSH≠true or no PROM_API_TOKEN)'}`,
  )
  console.log(
    `[worker] keycrm jobs ${isKeycrmEnabled() ? 'ON' : 'off (KEYCRM_ENABLED≠true)'}: orders 1 min, new products 10 min, stock 30 min + nightly full`,
  )
}

startScheduler()

// Graceful shutdown.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`[worker] received ${signal}, shutting down`)
    server.close(() => process.exit(0))
  })
}
