# monopay integration

monoPay — one payment invoice per order + signed payment webhook (STAGE_MONOPAY).
Overriding rule: **minimal requests to monobank** (it blocks on excess).

- `createInvoice({amount, reference, ...})` — amount in UAH → kopecks; `X-Token`
  from `MONOPAY_TOKEN`; `validity` default 3h; returns `{invoiceId, pageUrl}`.
- `getInvoiceStatus(invoiceId)` — safety status check, used **only** by the worker
  for invoices with no webhook; returns `{status, modifiedDate, …}`.
- `verifyWebhookSignature(rawBody, xSign, pubKeyBase64)` — ECDSA/SHA-256, never throws.
- `verifyWebhookWithRefresh(rawBody, xSign, store, opts)` — verifies, refetching the
  key only on failure and at most once / 10 min (§5); a bad-signature storm = one
  `fetchPublicKey`. `store` persists the key (settings in prod).
- `shouldApplyWebhook(incoming, stored)` — out-of-order guard by `modifiedDate` (§2).
- `isPaidStatus(status)` — `success` ⇒ paid.
- Request discipline: one process-wide rate limiter spaces every call; a **429**
  sets a cooldown and is **never retried** (`MonopayRateLimitedError`) — caller shows
  «менеджер надішле посилання на оплату»; only network errors retry, once; every call
  is logged with a counter (`monopayRequestCount()`).
- No token → `isConfigured()` false: checkout treats «Карткою онлайн» as "manager
  sends a link"; the order is still placed. `isConfigured()` never calls monobank (§7).
- Transport is monopay-local (NOT `http.ts`, whose shared retry would retry 429).
- Webhook handled at `/api/webhooks/monopay` (verify first, respond 200).
- Tests: `index.test.ts` — create invoice (mock fetch), sign/verify roundtrip,
  bad-signature storm = one key fetch, 429 halts calls.
