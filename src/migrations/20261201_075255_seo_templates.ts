import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "seo" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "seo_locales" (
  	"home_title" varchar DEFAULT 'DLSAuto — вживані автозапчастини з власної розбірки',
  	"home_description" varchar DEFAULT 'Інтернет-магазин вживаних автозапчастин із власної розбірки. Перевірені деталі з фото, гарантія, відправка в день замовлення. Запоріжжя та Дніпро.',
  	"category_title" varchar DEFAULT '{category} — вживані запчастини — DLSAuto',
  	"category_description" varchar DEFAULT 'Вживані деталі категорії «{category}» з власної розбірки DLSAuto. {count} — перевірені, з фото, гарантія. Запоріжжя та Дніпро.',
  	"brand_title" varchar DEFAULT 'Запчастини {brand} б/в — DLSAuto',
  	"brand_description" varchar DEFAULT 'Вживані запчастини {brand} з власної розбірки. {count} у наявності, з фото та гарантією. Відправка в день замовлення.',
  	"model_title" varchar DEFAULT 'Запчастини {brand} {model} {years} б/в — DLSAuto',
  	"model_description" varchar DEFAULT 'Вживані запчастини на {brand} {model} {years} з власної розбірки. {count} у наявності, перевірені, з фото та гарантією.',
  	"product_title" varchar DEFAULT '{partType} {position} {brand} {model} {years} б/в — DLSAuto',
  	"product_description" varchar DEFAULT '{name}. {condition}. {oem} {price} {city}. Перевірена деталь з фото, гарантія, відправка в день замовлення.',
  	"product_sold_title" varchar DEFAULT '{partType} {brand} {model} — продано — DLSAuto',
  	"product_sold_description" varchar DEFAULT '{name} — продано. Подивіться схожі вживані запчастини {brand} {model} у наявності на DLSAuto.',
  	"page_title" varchar DEFAULT '{title} — DLSAuto',
  	"page_description" varchar DEFAULT 'Вживані автозапчастини з власної розбірки DLSAuto — Запоріжжя та Дніпро.',
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  ALTER TABLE "seo_locales" ADD CONSTRAINT "seo_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."seo"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "seo_locales_locale_parent_id_unique" ON "seo_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "seo_locales_parent_id_idx" ON "seo_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "seo" CASCADE;
  DROP TABLE "seo_locales" CASCADE;`)
}
