# keycrm integration

KeyCRM — master for stock & orders (DEV_CONTEXT §6, `docs/stages/KEYCRM_PLAN.md`,
spec `docs/integrations/keycrm/api.yaml`). Everything is behind `KEYCRM_ENABLED`.

| File                      | What                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `config.ts`               | env (`KEYCRM_*`), payment-method / delivery-service ids (Р81)                                          |
| `client.ts`               | typed GET/POST/PUT, one process-wide limiter (≥ 3 s), retries on 429/5xx, PD-free logs, read-only mode |
| `api.ts`                  | endpoints: order create/find, stocks, offers, products import, set stock                               |
| `order-map.ts`            | site order → `POST /order` body; status group → our status                                             |
| `sync.ts`                 | one sync attempt (idempotent via `source_uuid`), backoff, post-sync stock re-read                      |
| `stock-rule.ts`           | **no double counting**: `quantity = in_stock − in_reserve − local hold`                                |
| `webhook.ts`              | secret check, order-webhook decision (stale retries dropped, Р87)                                      |
| `link-ids.ts`             | plan for `pnpm keycrm:link-ids`                                                                        |
| `catalog.ts`, `stocks.ts` | KeyCRM import files (page «Фіди»)                                                                      |

DB side — `src/lib/keycrm/`; routes — `src/app/api/webhooks/keycrm/`; jobs — `src/worker/keycrm.ts`.
No direct fetch from components or pages — everything goes through this module.
