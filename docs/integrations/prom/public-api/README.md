# Prom — публичное API, копия спецификации

Источник: https://public-api.docs.prom.ua/ (Swagger UI), файлы — `https://public-api.docs.prom.ua/documentation/<путь>`.
Скачано 18.12.2026 (STAGE_PRICE_SYNC_0). Сохранены `index.yaml` (описание API, список методов), `Products/` и `common/` —
без изменений. Остальные разделы (заказы, сообщения, чат, доставка) не сохранялись — для цены не нужны.

Главное для цены — `Products/schemas/PostProductRequestBody.yaml` (`POST /products/edit`, по id Prom),
`Products/schemas/PostProductByExternalIdRequestBody.yaml` (`POST /products/edit_by_external_id`),
`Products/responses/PostProductResponse.yaml` (`processed_ids` + `errors`), `Products/paths/GetProduct.yaml`.
