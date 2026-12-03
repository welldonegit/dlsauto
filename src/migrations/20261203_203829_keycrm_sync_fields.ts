import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "products" ADD COLUMN "keycrm_offer_id" numeric;
  ALTER TABLE "products" ADD COLUMN "keycrm_product_id" numeric;
  ALTER TABLE "orders" ADD COLUMN "sync_attempts" numeric DEFAULT 0;
  ALTER TABLE "orders" ADD COLUMN "synced_at" timestamp(3) with time zone;
  ALTER TABLE "orders" ADD COLUMN "keycrm_status_id" numeric;
  ALTER TABLE "orders" ADD COLUMN "keycrm_status_changed_at" timestamp(3) with time zone;
  ALTER TABLE "orders" ADD COLUMN "sync_error" varchar;
  ALTER TABLE "orders" ADD COLUMN "delivery_city_ref" varchar;
  ALTER TABLE "orders" ADD COLUMN "delivery_warehouse_ref" varchar;
  CREATE INDEX "products_keycrm_offer_id_idx" ON "products" USING btree ("keycrm_offer_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "products_keycrm_offer_id_idx";
  ALTER TABLE "products" DROP COLUMN "keycrm_offer_id";
  ALTER TABLE "products" DROP COLUMN "keycrm_product_id";
  ALTER TABLE "orders" DROP COLUMN "sync_attempts";
  ALTER TABLE "orders" DROP COLUMN "synced_at";
  ALTER TABLE "orders" DROP COLUMN "keycrm_status_id";
  ALTER TABLE "orders" DROP COLUMN "keycrm_status_changed_at";
  ALTER TABLE "orders" DROP COLUMN "sync_error";
  ALTER TABLE "orders" DROP COLUMN "delivery_city_ref";
  ALTER TABLE "orders" DROP COLUMN "delivery_warehouse_ref";`)
}
