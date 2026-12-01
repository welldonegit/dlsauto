# novaposhta integration

Nova Poshta API (v2 JSON, `api.novaposhta.ua/v2.0/json/`) — city + warehouse
autocomplete for the checkout (stage 5). Implements the shared `ShippingProvider`
contract (`../shipping/types.ts`): `isConfigured`, `searchCities`, `getWarehouses`.

- Key: `NOVAPOSHTA_API_KEY` (env, server-only) — **optional**. The reference
  methods `Address.getCities` and `AddressGeneral.getWarehouses` answer with an
  empty apiKey (verified live 2026-12-01), so `isConfigured()` is always true and
  the checkout autocomplete works without a key. The key is still sent when set
  (needed only for non-reference methods like waybill creation — out of scope).
  Runtime outage degrades to plain text in the checkout (the live warehouse
  dropdown only appears after a city is picked from live suggestions).
- Transport: `../http.ts` (`requestJson`) — timeout, retries (429/5xx), logging.
- Dictionaries are cached in the DB by `../shipping` (collection `shipping-cache`),
  refreshed nightly by the worker (stage 6). No direct fetch from components/pages.
- Tests: `index.test.ts` (mock fetch — parsing, key gating, API-failure handling).
