import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "settings" ADD COLUMN "payment_card_online" boolean DEFAULT true;
  ALTER TABLE "settings" ADD COLUMN "payment_cash_on_delivery" boolean DEFAULT true;
  ALTER TABLE "settings" ADD COLUMN "payment_prepayment_enabled" boolean DEFAULT false;
  ALTER TABLE "settings" ADD COLUMN "payment_prepayment_amount" numeric;
  ALTER TABLE "settings_locales" ADD COLUMN "payment_prepayment_condition_text" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "settings" DROP COLUMN "payment_card_online";
  ALTER TABLE "settings" DROP COLUMN "payment_cash_on_delivery";
  ALTER TABLE "settings" DROP COLUMN "payment_prepayment_enabled";
  ALTER TABLE "settings" DROP COLUMN "payment_prepayment_amount";
  ALTER TABLE "settings_locales" DROP COLUMN "payment_prepayment_condition_text";`)
}
