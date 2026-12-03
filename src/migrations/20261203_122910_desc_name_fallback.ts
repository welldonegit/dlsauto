import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Auto-description fallback first line (owner 03.12): «{partType}.» → «{name}.» so
// parts without a model (wheels/tyres) open with the product name, not a bare
// «Диски.». New column defaults cover a clean DB; a stored template is rewritten
// only when it still equals the previous starter (compared whitespace-insensitive);
// a template edited in the admin is left alone. SQL kept flush-left so the stored
// lines carry no indentation.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
ALTER TABLE "seo_locales" ALTER COLUMN "product_auto_description" SET DEFAULT '{partType} для {car}. | {name}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.
Гарантія: {warranty}.
Деталь на складі: {city}.
Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.';
UPDATE "seo_locales" SET "product_auto_description" = '{partType} для {car}. | {name}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.
Гарантія: {warranty}.
Деталь на складі: {city}.
Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.'
WHERE regexp_replace("product_auto_description", '[[:space:]]+', ' ', 'g') = regexp_replace('{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.
Гарантія: {warranty}.
Деталь на складі: {city}.
Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.', '[[:space:]]+', ' ', 'g');
ALTER TABLE "seo_locales" ALTER COLUMN "product_auto_description_sold" SET DEFAULT '{partType} для {car}. | {name}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.';
UPDATE "seo_locales" SET "product_auto_description_sold" = '{partType} для {car}. | {name}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.'
WHERE regexp_replace("product_auto_description_sold", '[[:space:]]+', ' ', 'g') = regexp_replace('{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.', '[[:space:]]+', ' ', 'g');`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
ALTER TABLE "seo_locales" ALTER COLUMN "product_auto_description" SET DEFAULT '{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.
Гарантія: {warranty}.
Деталь на складі: {city}.
Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.';
UPDATE "seo_locales" SET "product_auto_description" = '{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.
Гарантія: {warranty}.
Деталь на складі: {city}.
Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.'
WHERE regexp_replace("product_auto_description", '[[:space:]]+', ' ', 'g') = regexp_replace('{partType} для {car}. | {name}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.
Гарантія: {warranty}.
Деталь на складі: {city}.
Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.', '[[:space:]]+', ' ', 'g');
ALTER TABLE "seo_locales" ALTER COLUMN "product_auto_description_sold" SET DEFAULT '{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.';
UPDATE "seo_locales" SET "product_auto_description_sold" = '{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.'
WHERE regexp_replace("product_auto_description_sold", '[[:space:]]+', ' ', 'g') = regexp_replace('{partType} для {car}. | {name}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.', '[[:space:]]+', ' ', 'g');`)
}
