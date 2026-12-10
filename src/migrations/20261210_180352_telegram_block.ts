import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_pages_blocks_telegram_items_icon" AS ENUM('service', 'parts', 'buyout');
  CREATE TABLE "pages_blocks_telegram_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"icon" "enum_pages_blocks_telegram_items_icon" DEFAULT 'service'
  );
  
  CREATE TABLE "pages_blocks_telegram_items_locales" (
  	"title" varchar,
  	"text" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "pages_blocks_telegram" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_telegram_locales" (
  	"heading" varchar,
  	"text" varchar,
  	"button_label" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  ALTER TABLE "pages_blocks_telegram_items" ADD CONSTRAINT "pages_blocks_telegram_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_telegram"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_telegram_items_locales" ADD CONSTRAINT "pages_blocks_telegram_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_telegram_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_telegram" ADD CONSTRAINT "pages_blocks_telegram_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_telegram_locales" ADD CONSTRAINT "pages_blocks_telegram_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_telegram"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "pages_blocks_telegram_items_order_idx" ON "pages_blocks_telegram_items" USING btree ("_order");
  CREATE INDEX "pages_blocks_telegram_items_parent_id_idx" ON "pages_blocks_telegram_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "pages_blocks_telegram_items_locales_locale_parent_id_unique" ON "pages_blocks_telegram_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "pages_blocks_telegram_items_locales_parent_id_idx" ON "pages_blocks_telegram_items_locales" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_telegram_order_idx" ON "pages_blocks_telegram" USING btree ("_order");
  CREATE INDEX "pages_blocks_telegram_parent_id_idx" ON "pages_blocks_telegram" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_telegram_path_idx" ON "pages_blocks_telegram" USING btree ("_path");
  CREATE UNIQUE INDEX "pages_blocks_telegram_locales_locale_parent_id_unique" ON "pages_blocks_telegram_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "pages_blocks_telegram_locales_parent_id_idx" ON "pages_blocks_telegram_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "pages_blocks_telegram_items" CASCADE;
  DROP TABLE "pages_blocks_telegram_items_locales" CASCADE;
  DROP TABLE "pages_blocks_telegram" CASCADE;
  DROP TABLE "pages_blocks_telegram_locales" CASCADE;
  DROP TYPE "public"."enum_pages_blocks_telegram_items_icon";`)
}
