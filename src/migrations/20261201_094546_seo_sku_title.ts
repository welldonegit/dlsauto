import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ALTER COLUMN "product_title" SET DEFAULT '{name} · {sku} — DLSAuto';
  ALTER TABLE "seo_locales" ALTER COLUMN "product_sold_title" SET DEFAULT '{name} — продано · {sku} — DLSAuto';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ALTER COLUMN "product_title" SET DEFAULT '{name} — DLSAuto';
  ALTER TABLE "seo_locales" ALTER COLUMN "product_sold_title" SET DEFAULT '{name} — продано — DLSAuto';`)
}
