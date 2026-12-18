Source: https://docs.keycrm.app/api.yaml (rendered at https://docs.keycrm.app/), retrieved 2026-12-18

Excerpts: info header (lines 1-20), tags Products/Offer (lines 61-81), PUT /products/{productId} (3481-3627), /offers and /offers/stocks (3929-4200). Full file: raw/api.yaml

openapi: 3.0.0
info:
  title: keyCRM OpenAPI documentation
  description: |
    **Зверніть увагу:**

    1. **Авторизація:** потрібно передавати заголовок у форматі `Bearer + ваш-API-ключ` 
       (наприклад: `authorization: Bearer ВашКлюч`). Детальніше: [як отримати API-ключ](https://help.keycrm.app/uk/process-automation-api-and-more/where-to-get-an-api-key).

    2. **Обмеження:** встановлено ліміт до **20 запитів на хвилину** по одному API-ключу.

    3. **Формат часу:** у всіх сутностях використовується **UTC (GMT+0)**. Це стосується зчитування (GET), фільтрації за часом та створення нових записів (POST).

    4. **Фільтрація:** виконується через query-параметри у форматі `filter[поле]=значення`. Для передачі кількох значень одного фільтра перераховуйте їх через кому. Приклад:
        ```
          GET /order?filter[status_id]=1,4
        ```
  version: 1.2.0
servers:
  - url: https://openapi.keycrm.app/v1
...
  - name: Products
    x-displayName: Товари
    description: |
      - Товар — це контейнер верхнього рівня із загальною інформацією (назва, категорія, зображення).
        Ціна, SKU, залишки та габарити зберігаються виключно на рівні варіанту (`Offer`), не товару.
      - При створенні товару завжди автоматично створюється один дефолтний `Offer`.
        Навіть якщо товар без варіантів — він все одно має один дефолтний `Offer`.
      - Для товарів без варіантів `PUT /products/{productId}` дозволяє оновлювати ціну, SKU та габарити
        напряму — система автоматично застосує зміни до дефолтного `Offer`.
      - Додаткові варіанти створюються окремим запитом `POST /products/{productId}/offers`.
      - Для оновлення залишків використовуйте `PUT /offers/stocks` — це стосується всіх товарів,
        включно з тими що не мають варіантів.
  - name: Offer
    x-displayName: Варіанти товарів
    description: |
      - `Offer` — це конкретний варіант товару. Саме на рівні `Offer` зберігаються ціна, артикул (`sku`), залишки та габарити.
      - Кожен товар має мінімум один `Offer` — дефолтний, який створюється автоматично разом з товаром.
      - Щоб отримати дані батьківського товару разом з варіантом, використовуйте `GET /offers?include=product`.
      - Для оновлення варіанту передавайте або внутрішній `id`, або `sku` — один з них обов'язковий.
      - Оновлення варіантів (`PUT /offers`) та оновлення залишків (`PUT /offers/stocks`) — різні ендпоінти з різною структурою запиту.
      - Якщо використовуєте кілька складів, передавайте `filter[details]=true` для отримання розбивки залишків по кожному складу окремо.
...
    put:
      tags:
        - Products
      summary: Оновлення існуючого товару
      parameters:
        - name: productId
          in: path
          required: true
          description: Ідентифікатор товару
          schema:
            type: string
        - $ref: '#/components/parameters/acceptParam'
      description: Даний маршрут оновлює існуючий товар.
      operationId: updateExistingProduct
      requestBody:
        description: Приклад об'єкту запиту для оновлення існуючого товару
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                name:
                  type: string
                  description: Назва товару
                  example: Iphone XS max 256gb
                description:
                  type: string
                  description: Опис товару
                  example: Ущільнена тканина, дві ручки, основне відділення та золотиста фурнітура.
                pictures:
                  description: Зображення товару, максимум 6 штук, перше - головне
                  type: array
                  items:
                    type: string
                  example:
                    - https://i.etsystatic.com/22591342/r/il/52142a/2285383547/il_570xN.2285383547_h8a2.jpg
                    - https://via.assets.so/img.jpg?w=400&h=150&tc=blue&bg=#cecece
                currency_code:
                  type: string
                  description: Валюта товару
                  example: UAH
                sku:
                  type: string
                  description: Артикул товару
                  example: 001-242
                barcode:
                  description: Штрих-код товару
                  type: string
                  example: '11222111211'
                price:
                  type: number
                  example: 124.5
                  description: Ціна товару за одиницю
                purchased_price:
                  type: number
                  example: 124.5
                  description: Ціна закупівлі товару за одиницю
                unit_type:
                  type: string
                  example: кг
                  description: Одиниці виміру товару
                weight:
                  type: number
                  example: 12.5
                  description: Вага товару за замовчуванням
                length:
                  type: number
                  example: 25
                  description: Довжина товару за замовчуванням
                width:
                  type: number
                  example: 10
                  description: Ширина товару за замовчуванням
                height:
                  type: number
                  example: 7.5
                  description: Висота товару за замовчуванням в системних одиницях
                category_id:
                  type: number
                  example: 1
                  description: ID категорії товару
                custom_fields:
                  type: array
                  description: Користувацькі поля в товарі
                  items:
                    type: object
                    properties:
                      uuid:
                        description: Зовнішній ідентифікатор поля
                        type: string
                        example: CT_1108
                      value:
                        description: Значення поля. Для полів з типом `select (список/мультисписок)` передавати масив рядків.
                        type: string
                        example: Лорд
      responses:
        '202':
          description: Успішна відповідь від сервера.
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Product'
        '401':
          description: Помилка авторизації.
        '404':
          description: Товар не знайдено.
      security:
        - bearerAuth: {}
  /products/import:
...
  /offers:
    get:
      tags:
        - Offer
      summary: Отримання варіантів товарів
      description: Даний маршрут дозволяє отримати список варіантів товарів. Якщо потрібно отримати інформацію про товар, якому належить варіант, то вкажіть параметр `include=product`.
      operationId: getPaginatedListOfOffers
      parameters:
        - $ref: '#/components/parameters/acceptParam'
        - $ref: '#/components/parameters/limitParam'
        - $ref: '#/components/parameters/pageParam'
        - name: include
          in: query
          description: ' Підключення додаткових асоціацій<br/><br/> Допустимі асоціації `product` '
          required: false
          style: form
          explode: true
          schema:
            type: string
        - name: sort
          in: query
          description: Сортування списку вариантів товарів
          required: false
          style: form
          explode: true
          schema:
            type: string
          examples:
            sort_asc:
              value: id
              summary: Сортування за зростанням
            sort_desc:
              value: '-id'
              summary: Сортування за зменшенням
        - name: filter
          in: query
          description: |
            Передається у форматі filter[поле]=значення. Кілька значень — через кому.
            Приклад: ?filter[id]=1,2&filter[sku]=sku1,sku2
          required: false
          style: deepObject
          explode: true
          schema:
            type: object
          examples:
            filter_by_id:
              value:
                id: 1,2
              summary: Фільтр за ідентифікатором варіанту товару
            filter_by_product_id:
              value:
                product_id: 1,2
              summary: Фільтр за ідентифікатором товару в каталозі keyCRM
            filter_by_sku:
              value:
                sku: sku1,sku2
              summary: Фільтр по артикулу
            filter_by_is_archived:
              value:
                is_archived: true
              summary: 'Фільтр за статусом архівації варіанту товару, допустимі значення: true, false'
      responses:
        '200':
          description: Успішна відповідь для запиту з параметром `include=product`. Результат у пагінованому вигляді.
          content:
            application/json:
              schema:
                type: object
                allOf:
                  - $ref: '#/components/schemas/PaginatedResponse'
                  - properties:
                      data:
                        type: array
                        items:
                          $ref: '#/components/schemas/Offer'
        '401':
          description: Помилка авторизації.
      security:
        - bearerAuth: {}
    put:
      tags:
        - Offer
      summary: Редагування варіантів товару
      description: Даний маршрут дозволяє змінити параметри вартості, закупівельної вартості, ваги і габаритів варіанту товару.
      operationId: offersUpdate
      requestBody:
        description: Приклад об'єкту запиту для зміни варіантів. Для кожного з товарів у масиві обов'язково має бути вказано один з параметрів, id або sku.
        required: true
        content:
          application/json:
            schema:
              type: object
              required:
                - offers
              properties:
                offers:
                  type: array
                  maximum: 10000
                  items:
                    type: object
                    properties:
                      id:
                        type: integer
                        example: 1
                        description: ID варіанту товару у keyCRM
                      sku:
                        type: string
                        example: 001-242
                        description: Артикул варіанту товару
                      price:
                        type: number
                        example: 11.99
                        description: Вартість варіанту товару
                      purchased_price:
                        type: number
                        example: 9.99
                        description: Закупівельна вартість варіанту товару
                      weight:
                        type: number
                        example: 0.2
                        description: Вага варіанту товару в одиницях налаштувань у keyCRM
                      height:
                        type: number
                        example: 10
                        description: Висота варіанту товару в одиницях налаштувань у keyCRM
                      image_url:
                        type: string
                        example: https://example.com/image.jpg
                        description: Посилання на зображення варіанту товару
                      length:
                        type: number
                        example: 15
                        description: Довжина варіанту товару в одиницях налаштувань у keyCRM
                      width:
                        type: number
                        example: 5
                        description: Ширина варіанту товару в одиницях налаштувань у keyCRM
      responses:
        '202':
          description: Успішна відповідь
          content:
            application/json:
              schema:
                type: object
                properties:
                  status:
                    type: boolean
                    example: true
        '401':
          description: Помилка авторизації.
        '422':
          description: Помилка валідації.
      security:
        - bearerAuth: {}
  /offers/stocks:
    get:
      tags:
        - Offer
      summary: Отримання списку залишків
      description: Даний маршрут повертає список залишків.
      operationId: getPaginatedListOfStocks
      parameters:
        - $ref: '#/components/parameters/acceptParam'
        - $ref: '#/components/parameters/limitParam'
        - $ref: '#/components/parameters/pageParam'
        - name: filter
          in: query
          description: |
            Передається у форматі filter[поле]=значення. Кілька значень — через кому.
            Приклад: ?filter[offers_id]=4545,4546&filter[offers_sku]=sku001,sku002
          required: false
          style: deepObject
          explode: true
          schema:
            type: object
          examples:
            filter_by_offers_id:
              value:
                offers_id: 4545,4546
              summary: 'Фільтр за ідентифікатором варіанту товару, допустимі значення: 1, 10, 4546, ...'
            filter_by_offers_sku:
              value:
                offers_sku: sku001,sku002
              summary: 'Фільтр за sku варіанту товару, допустимі значення: sku001, sku002, ...'
            filter_by_details:
              value:
                details: true
              summary: Отримувати залишки по кожному складу окремо
            filter_combined:
              value:
                offers_id: 1
                offers_sku: sku001
                details: true
              summary: Комбінований приклад
      responses:
        '200':
          description: Успішна відповідь для запиту з параметром `filter[details]=true`. Результат у пагінованому вигляді.
          content:
            application/json:
              schema:
                type: object
                allOf:
                  - $ref: '#/components/schemas/PaginatedResponse'
                  - properties:
                      data:
                        type: array
                        items:
                          $ref: '#/components/schemas/OfferStocks'
        '401':
          description: Помилка авторизації.
      security:
        - bearerAuth: {}
    put:
      tags:
        - Offer
      summary: Оновлення залишків товару на складі
      description: Створює запис руху товарів для приведення залишків на складі до потрібної кількості.
      operationId: offersStocksUpdate
      requestBody:
        description: Приклад об'єкту запиту для зміни залишків на складі. Для кожного із товарів у масиві обов'язково має бути вказаний один із параметрів, offer_id або sku
        required: true
        content:
          application/json:
            schema:
              type: object
              required:
                - warehouse_id
                - stocks
              properties:
                warehouse_id:
                  type: integer
                  description: Ідентифікатор складу. Обов'язкове поле
                  example: 1
                stocks:
                  type: array
                  maximum: 10000
                  items:
                    type: object
                    required:
                      - quantity
                    properties:
                      id:
                        type: integer
                        example: 1
                        description: ID варіанту товару у keyCRM
                      sku:
                        type: string
                        example: 001-242
                        description: Артикул товару
                      quantity:
                        type: number
                        example: 1
                        description: Кількість одиниць на складі
      responses:
        '202':
          description: Успішна відповідь
          content:
            application/json:
              schema:
                type: object
                properties:
                  status:
                    type: boolean
                    example: true
        '401':
          description: Помилка авторизації.
        '422':
          description: Помилка валідації.
      security:
        - bearerAuth: {}
  /custom-fields:
    get:
