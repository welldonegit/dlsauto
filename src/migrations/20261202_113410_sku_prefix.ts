import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "models" ADD COLUMN "sku_prefix" varchar;
  CREATE UNIQUE INDEX "models_sku_prefix_idx" ON "models" USING btree ("sku_prefix");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "models_sku_prefix_idx";
  ALTER TABLE "models" DROP COLUMN "sku_prefix";`)
}
