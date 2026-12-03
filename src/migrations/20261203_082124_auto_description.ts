import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  // Manual-description toggle (owner 03.12): default on. The continuation lines of
  // the seo_locales defaults are kept flush-left — renderAutoDescription trims each
  // line, but a clean DB default avoids baked-in indentation.
  await db.execute(sql`
ALTER TABLE "products" ADD COLUMN "show_description" boolean DEFAULT true;
ALTER TABLE "seo_locales" ADD COLUMN "product_auto_description" varchar DEFAULT '{partType} для {car}. | {partType}.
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
ALTER TABLE "seo_locales" ADD COLUMN "product_auto_description_sold" varchar DEFAULT '{partType} для {car}. | {partType}.
Розташування: {position}.
Підходить також на: {alsoFits}.
Характеристики: {specs}.
Стан: {condition}.
Знято з авто {donorYear} року, пробіг {donorMileage} км.
Оригінальний номер (OEM): {oem}.
Артикул: {sku}.';`)
  // Existing Prom imports carry chopped descriptions — hide the manual text for
  // every product that came from Prom (has a promId). Parts made in the admin or
  // from the client table keep the default (on).
  await db.execute(sql`UPDATE "products" SET "show_description" = false WHERE "prom_id" IS NOT NULL;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
ALTER TABLE "products" DROP COLUMN "show_description";
ALTER TABLE "seo_locales" DROP COLUMN "product_auto_description";
ALTER TABLE "seo_locales" DROP COLUMN "product_auto_description_sold";`)
}
