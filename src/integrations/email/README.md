# email integration

Transactional buyer email — order confirmation, in Ukrainian (stage 5).

- `sendOrderConfirmation(data)` — never throws; the order never fails on email.
- Live transport: **Resend** over HTTP (no extra dependency), `RESEND_API_KEY` +
  `EMAIL_FROM`. No provider → the message is written to the log (`transport: 'log'`).
- SMTP (nodemailer) can replace Resend on owner approval of the dependency
  (DEV_CONTEXT §6 — provider decided in stage 5; see STAGE_5_REPORT).
- Transport helper: `../http.ts`. Tests: `index.test.ts` (log fallback, Resend path,
  send-failure fallback, no-address skip — all on mocks).
