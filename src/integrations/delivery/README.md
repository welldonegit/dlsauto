# delivery integration

Delivery (`delivery-auto.com`, public catalog API v4) — city + warehouse
autocomplete for the checkout (stage 5). Same `ShippingProvider` contract as Nova
Poshta. Doc: `docs/integrations/API_Delivery_v3_5_3.pdf`.

- No key needed: the `/api/v4/Public/*` methods are public (verified live
  2026-12-01), so `isConfigured()` is always true. `DELIVERY_API_KEY` is
  unused for the catalog and reserved for future waybill methods.
- Endpoints: cities → `GET /Public/GetAreasList?culture=uk-UA&country=1&cityName=`
  (a Delivery "area" is a settlement; without `fl_all` only warehouse-bearing
  cities are returned); warehouses → `GET /Public/GetWarehousesList?CityId=`.
  Envelope `{ status, data }`.
- Transport: `../http.ts`. Dictionaries cached in the DB via `../shipping`.
- The raw field names are mapped to the shared `ShippingCity`/`ShippingWarehouse`
  shape; if the live payload differs, only the mapping in `index.ts` changes.
- Tests: `index.test.ts` (mock fetch — parsing, endpoints, query filter).
