import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_products_ru_auto_name_mode" AS ENUM('auto', 'manual');
  CREATE TYPE "public"."enum_products_ru_auto_attrs_mode" AS ENUM('auto', 'manual');
  ALTER TABLE "products" ADD COLUMN "ru_auto_name_mode" "enum_products_ru_auto_name_mode";
  ALTER TABLE "products" ADD COLUMN "ru_auto_name_stamp" varchar;
  ALTER TABLE "products" ADD COLUMN "ru_auto_attrs_mode" "enum_products_ru_auto_attrs_mode";
  ALTER TABLE "products" ADD COLUMN "ru_auto_attrs_stamp" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "products" DROP COLUMN "ru_auto_name_mode";
  ALTER TABLE "products" DROP COLUMN "ru_auto_name_stamp";
  ALTER TABLE "products" DROP COLUMN "ru_auto_attrs_mode";
  ALTER TABLE "products" DROP COLUMN "ru_auto_attrs_stamp";
  DROP TYPE "public"."enum_products_ru_auto_name_mode";
  DROP TYPE "public"."enum_products_ru_auto_attrs_mode";`)
}
