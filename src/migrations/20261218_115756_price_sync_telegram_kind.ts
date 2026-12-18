import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_telegram_messages_kind" ADD VALUE 'prices';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "telegram_messages" ALTER COLUMN "kind" SET DATA TYPE text;
  DROP TYPE "public"."enum_telegram_messages_kind";
  CREATE TYPE "public"."enum_telegram_messages_kind" AS ENUM('order', 'lead', 'review', 'lead-photos');
  ALTER TABLE "telegram_messages" ALTER COLUMN "kind" SET DATA TYPE "public"."enum_telegram_messages_kind" USING "kind"::"public"."enum_telegram_messages_kind";`)
}
