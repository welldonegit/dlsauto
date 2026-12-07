import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_pages_blocks_what_else_we_do_cards_open_dialog" AS ENUM('sto', 'fuel', 'buyout', 'car-order');
  ALTER TABLE "pages_blocks_what_else_we_do_cards" ADD COLUMN "open_dialog" "enum_pages_blocks_what_else_we_do_cards_open_dialog";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "pages_blocks_what_else_we_do_cards" DROP COLUMN "open_dialog";
  DROP TYPE "public"."enum_pages_blocks_what_else_we_do_cards_open_dialog";`)
}
