import http from 'node:http'

import { assertRequiredEnv } from '@/lib/env-validate'
import { log } from '@/integrations/http'
import { runMonopayReconcile } from '@/worker/monopay-reconcile'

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
// per invoice) and releases expired reserves without any bank call. Other jobs —
// KeyCRM/Prom polling, nightly stock reconciliation, dictionary refresh — land
// here from stage 6. `void` + catch so a failed tick never crashes the worker.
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

function startScheduler(): void {
  // First run shortly after boot (not at import/startup — §7), then every 5 min.
  setTimeout(tickReconcile, 30_000)
  setInterval(tickReconcile, RECONCILE_INTERVAL_MS)
  console.log(`[worker] scheduler started (monopay reconcile every ${RECONCILE_INTERVAL_MS}ms)`)
}

startScheduler()

// Graceful shutdown.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`[worker] received ${signal}, shutting down`)
    server.close(() => process.exit(0))
  })
}
