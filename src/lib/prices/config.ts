/**
 * Price switches (CATALOG_PLAN Р92, STAGE_PRICE_SYNC_1). Both off unless `true`:
 *  - `PRICE_FROM_KEYCRM` — the worker reads «Вартість» from KeyCRM and writes it
 *    to linked products; the admin shows their price read-only; `prom:sync` and
 *    the admin table import stop changing it;
 *  - `PROM_PRICE_PUSH` — a price change of a product with a promId is queued
 *    (`price-pushes`) and the worker sends it to Prom.
 * Read where the code runs: web (admin, its hooks) and worker (jobs, scripts).
 */
export function isPriceFromKeycrm(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PRICE_FROM_KEYCRM === 'true'
}

export function isPromPricePush(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PROM_PRICE_PUSH === 'true'
}
