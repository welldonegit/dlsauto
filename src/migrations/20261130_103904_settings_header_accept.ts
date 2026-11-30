import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "settings_locales" ADD COLUMN "header_note" varchar;
  ALTER TABLE "settings_locales" ADD COLUMN "delivery_accept_cash_note" varchar;
  ALTER TABLE "settings_locales" ADD COLUMN "delivery_accept_cashless_note" varchar;
  ALTER TABLE "settings_locales" ADD COLUMN "delivery_accept_warranty_template" varchar;
  ALTER TABLE "settings_locales" ADD COLUMN "delivery_accept_return_note" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "settings_locales" DROP COLUMN "header_note";
  ALTER TABLE "settings_locales" DROP COLUMN "delivery_accept_cash_note";
  ALTER TABLE "settings_locales" DROP COLUMN "delivery_accept_cashless_note";
  ALTER TABLE "settings_locales" DROP COLUMN "delivery_accept_warranty_template";
  ALTER TABLE "settings_locales" DROP COLUMN "delivery_accept_return_note";`)
}
