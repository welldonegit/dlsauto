import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ALTER COLUMN "product_description" SET DEFAULT '{partType} {position} на {car}, артикул {sku}. | {partType} на {car}, артикул {sku}. | {name}, артикул {sku}. {condition}. {oem} {price} {city}. Перевірена деталь з фото, гарантія, відправка в день замовлення.';
  ALTER TABLE "seo_locales" ALTER COLUMN "product_sold_description" SET DEFAULT '{name} — продано, артикул {sku}. Подивіться схожі вживані запчастини {brand} {model} у наявності на DLSAuto.';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ALTER COLUMN "product_description" SET DEFAULT '{partType} {position} на {brand} {model} {years}. {condition}. {oem} {price} {city}. Перевірена деталь з фото, гарантія, відправка в день замовлення.';
  ALTER TABLE "seo_locales" ALTER COLUMN "product_sold_description" SET DEFAULT '{name} — продано. Подивіться схожі вживані запчастини {brand} {model} у наявності на DLSAuto.';`)
}
