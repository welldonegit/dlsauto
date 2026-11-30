# novaposhta integration

Nova Poshta API (v2 JSON, `api.novaposhta.ua/v2.0/json/`) — city + warehouse
autocomplete for the checkout (stage 5). Implements the shared `ShippingProvider`
contract (`../shipping/types.ts`): `isConfigured`, `searchCities`, `getWarehouses`.

- Key: `NOVAPOSHTA_API_KEY` (env, server-only). No key → `isConfigured()` false →
  the checkout city/warehouse fields work as plain text input.
- Transport: `../http.ts` (`requestJson`) — timeout, retries (429/5xx), logging.
- Dictionaries are cached in the DB by `../shipping` (collection `shipping-cache`),
  refreshed nightly by the worker (stage 6). No direct fetch from components/pages.
- Tests: `index.test.ts` (mock fetch — parsing, key gating, API-failure handling).
