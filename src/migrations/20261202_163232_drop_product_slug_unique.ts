import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "products_slug_idx";
  CREATE INDEX "products_slug_idx" ON "products" USING btree ("slug");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "products_slug_idx";
  CREATE UNIQUE INDEX "products_slug_idx" ON "products" USING btree ("slug");`)
}
