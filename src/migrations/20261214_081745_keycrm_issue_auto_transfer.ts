import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_products_keycrm_issue" AS ENUM('data_error', 'mismatch', 'manual_stock_check', 'no_stock', 'stale_day');
  ALTER TABLE "products" ADD COLUMN "keycrm_issue" "enum_products_keycrm_issue";
  ALTER TABLE "products" ADD COLUMN "keycrm_issue_text" varchar;
  ALTER TABLE "products" ADD COLUMN "keycrm_issue_at" timestamp(3) with time zone;
  ALTER TABLE "feeds" ADD COLUMN "keycrm_auto_transfer" boolean DEFAULT false;
  ALTER TABLE "feeds" ADD COLUMN "keycrm_auto_transfer_changed_at" timestamp(3) with time zone;
  CREATE INDEX "products_keycrm_issue_idx" ON "products" USING btree ("keycrm_issue");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "products_keycrm_issue_idx";
  ALTER TABLE "products" DROP COLUMN "keycrm_issue";
  ALTER TABLE "products" DROP COLUMN "keycrm_issue_text";
  ALTER TABLE "products" DROP COLUMN "keycrm_issue_at";
  ALTER TABLE "feeds" DROP COLUMN "keycrm_auto_transfer";
  ALTER TABLE "feeds" DROP COLUMN "keycrm_auto_transfer_changed_at";
  DROP TYPE "public"."enum_products_keycrm_issue";`)
}
