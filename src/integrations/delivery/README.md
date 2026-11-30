# delivery integration

Delivery (`delivery-auto.com`, public catalog API) — city + warehouse autocomplete
for the checkout (stage 5). Same `ShippingProvider` contract as Nova Poshta.

- Key: `DELIVERY_API_KEY` (env, server-only). No key → plain text input fallback.
- Transport: `../http.ts`. Dictionaries cached in the DB via `../shipping`.
- The raw field names are mapped to the shared `ShippingCity`/`ShippingWarehouse`
  shape; if the live payload differs, only the mapping in `index.ts` changes.
- Tests: `index.test.ts` (mock fetch — parsing, auth header, query filter, key gating).
