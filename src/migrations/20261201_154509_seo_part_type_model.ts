import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ADD COLUMN "part_type_model_title" varchar DEFAULT '{partType} {brand} {model} {years} б/в — DLSAuto';
  ALTER TABLE "seo_locales" ADD COLUMN "part_type_model_description" varchar DEFAULT '{partType} на {brand} {model} {years} — вживані, {count} у наявності. Перевірені, з фото, гарантія, відправка в день замовлення.';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" DROP COLUMN "part_type_model_title";
  ALTER TABLE "seo_locales" DROP COLUMN "part_type_model_description";`)
}
