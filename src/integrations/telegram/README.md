# telegram integration

Bot API notifications to the managers' group chat (DEV_CONTEXT §6, STAGE_TELEGRAM_NOTIFY_25):
new orders, leads and reviews.

- `config.ts` — `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`; either empty → off, one «telegram disabled» log line.
- `client.ts` — one `sendMessage` call (plain fetch, HTML parse mode, 10 s timeout). The token is in the URL — never logged.
- `html.ts` — escaping of customer input, 4096-character cap with «…».
- `messages.ts` — the uk texts (Kyiv time).

The site only queues (`src/lib/telegram/outbox.ts` → collection `telegram-messages`); the worker
sends with pacing and retries and cleans up old rows (`src/worker/telegram.ts`).
