# monopay integration

monoPay — payment invoice + signed payment webhook (stage 5).

- `createInvoice({amount, reference, ...})` — amount in UAH → kopecks; `X-Token`
  from `MONOPAY_TOKEN`; returns `{invoiceId, pageUrl}`.
- `verifyWebhookSignature(rawBody, xSign, pubKeyBase64?)` — ECDSA/SHA-256 verify
  against `MONOPAY_WEBHOOK_PUBKEY` (base64 PEM) or `fetchPublicKey()`. Never throws.
- No token → `isConfigured()` false: the checkout treats «Карткою онлайн» as
  "manager sends a payment link after confirmation"; the order is still placed.
- Transport: `../http.ts`. Webhook handled at `/api/webhooks/monopay` (verify first).
- Tests: `index.test.ts` (mock fetch invoice; real EC keypair sign/verify roundtrip).
