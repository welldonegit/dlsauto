import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_products_bulky_override" AS ENUM('auto', 'bulky', 'small');
  ALTER TABLE "part_types" ADD COLUMN "bulky" boolean DEFAULT false;
  ALTER TABLE "products" ADD COLUMN "bulky_override" "enum_products_bulky_override" DEFAULT 'auto';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "part_types" DROP COLUMN "bulky";
  ALTER TABLE "products" DROP COLUMN "bulky_override";
  DROP TYPE "public"."enum_products_bulky_override";`)
}
