import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Скидка «Стара ціна» (polish 2, owner 18.12 Г1/Г3/Г5): `discountPercent` →
 * `oldPrice` (+ `onSale`, kept by the Products hook). A percent d > 0 becomes
 * `oldPrice = round(price / (1 − d/100))` — the struck price the site showed —
 * then the column goes. Down restores the percent from the two prices.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "products" ADD COLUMN "old_price" numeric;
  ALTER TABLE "products" ADD COLUMN "on_sale" boolean DEFAULT false;
  UPDATE "products"
     SET "old_price" = round("price" / (1 - "discount_percent" / 100.0))
   WHERE "discount_percent" > 0 AND "discount_percent" < 100 AND "price" > 0;
  UPDATE "products" SET "on_sale" = COALESCE("old_price" > "price" AND "price" > 0
                                AND round(("old_price" - "price") / "old_price" * 100) >= 1, false);
  ALTER TABLE "products" DROP COLUMN "discount_percent";`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "products" ADD COLUMN "discount_percent" numeric;
  UPDATE "products"
     SET "discount_percent" = round(("old_price" - "price") / "old_price" * 100)
   WHERE "old_price" > "price" AND "price" > 0;
  ALTER TABLE "products" DROP COLUMN "old_price";
  ALTER TABLE "products" DROP COLUMN "on_sale";`)
}
