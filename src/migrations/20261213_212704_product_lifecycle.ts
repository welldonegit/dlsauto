import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_products_lifecycle" AS ENUM('legacy', 'draft', 'awaiting_keycrm', 'open');
  ALTER TABLE "products" ADD COLUMN "lifecycle" "enum_products_lifecycle" DEFAULT 'legacy' NOT NULL;
  ALTER TABLE "products" ADD COLUMN "first_published_at" timestamp(3) with time zone;
  CREATE INDEX "products_lifecycle_idx" ON "products" USING btree ("lifecycle");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "products_lifecycle_idx";
  ALTER TABLE "products" DROP COLUMN "lifecycle";
  ALTER TABLE "products" DROP COLUMN "first_published_at";
  DROP TYPE "public"."enum_products_lifecycle";`)
}
