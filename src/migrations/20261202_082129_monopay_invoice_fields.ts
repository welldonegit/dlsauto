import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_orders_payment_monopay_status" AS ENUM('created', 'processing', 'hold', 'success', 'failure', 'reversed', 'expired');
  ALTER TABLE "orders" ADD COLUMN "payment_monopay_page_url" varchar;
  ALTER TABLE "orders" ADD COLUMN "payment_monopay_valid_until" timestamp(3) with time zone;
  ALTER TABLE "orders" ADD COLUMN "payment_monopay_modified_date" timestamp(3) with time zone;
  ALTER TABLE "orders" ADD COLUMN "payment_monopay_status" "enum_orders_payment_monopay_status";
  ALTER TABLE "orders" ADD COLUMN "payment_monopay_status_checks" numeric DEFAULT 0;
  ALTER TABLE "orders" ADD COLUMN "payment_monopay_last_check_at" timestamp(3) with time zone;
  ALTER TABLE "settings" ADD COLUMN "payment_invoice_validity_hours" numeric DEFAULT 3;
  ALTER TABLE "settings" ADD COLUMN "monopay_webhook_pub_key" varchar;
  ALTER TABLE "settings" ADD COLUMN "monopay_pub_key_fetched_at" timestamp(3) with time zone;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "orders" DROP COLUMN "payment_monopay_page_url";
  ALTER TABLE "orders" DROP COLUMN "payment_monopay_valid_until";
  ALTER TABLE "orders" DROP COLUMN "payment_monopay_modified_date";
  ALTER TABLE "orders" DROP COLUMN "payment_monopay_status";
  ALTER TABLE "orders" DROP COLUMN "payment_monopay_status_checks";
  ALTER TABLE "orders" DROP COLUMN "payment_monopay_last_check_at";
  ALTER TABLE "settings" DROP COLUMN "payment_invoice_validity_hours";
  ALTER TABLE "settings" DROP COLUMN "monopay_webhook_pub_key";
  ALTER TABLE "settings" DROP COLUMN "monopay_pub_key_fetched_at";
  DROP TYPE "public"."enum_orders_payment_monopay_status";`)
}
