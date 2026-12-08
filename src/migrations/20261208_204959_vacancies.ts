import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_leads_type" ADD VALUE 'vacancy';
  CREATE TABLE "vacancies_sections" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "vacancies_sections_locales" (
  	"title" varchar NOT NULL,
  	"items" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "vacancies" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"_order" varchar,
  	"slug" varchar,
  	"published" boolean DEFAULT false,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "vacancies_locales" (
  	"title" varchar NOT NULL,
  	"direction" varchar,
  	"experience" varchar,
  	"salary" varchar,
  	"format" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "vacancies_page_reasons" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "vacancies_page_reasons_locales" (
  	"title" varchar NOT NULL,
  	"text" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "vacancies_page" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_image_id" integer,
  	"why_image_id" integer,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "vacancies_page_locales" (
  	"heading" varchar,
  	"intro" varchar,
  	"why_heading" varchar,
  	"list_heading" varchar,
  	"empty_text" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "vacancies_id" integer;
  ALTER TABLE "vacancies_sections" ADD CONSTRAINT "vacancies_sections_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."vacancies"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "vacancies_sections_locales" ADD CONSTRAINT "vacancies_sections_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."vacancies_sections"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "vacancies_locales" ADD CONSTRAINT "vacancies_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."vacancies"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "vacancies_page_reasons" ADD CONSTRAINT "vacancies_page_reasons_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."vacancies_page"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "vacancies_page_reasons_locales" ADD CONSTRAINT "vacancies_page_reasons_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."vacancies_page_reasons"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "vacancies_page" ADD CONSTRAINT "vacancies_page_hero_image_id_media_id_fk" FOREIGN KEY ("hero_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "vacancies_page" ADD CONSTRAINT "vacancies_page_why_image_id_media_id_fk" FOREIGN KEY ("why_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "vacancies_page_locales" ADD CONSTRAINT "vacancies_page_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."vacancies_page"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "vacancies_sections_order_idx" ON "vacancies_sections" USING btree ("_order");
  CREATE INDEX "vacancies_sections_parent_id_idx" ON "vacancies_sections" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "vacancies_sections_locales_locale_parent_id_unique" ON "vacancies_sections_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "vacancies_sections_locales_parent_id_idx" ON "vacancies_sections_locales" USING btree ("_parent_id");
  CREATE INDEX "vacancies__order_idx" ON "vacancies" USING btree ("_order");
  CREATE UNIQUE INDEX "vacancies_slug_idx" ON "vacancies" USING btree ("slug");
  CREATE INDEX "vacancies_updated_at_idx" ON "vacancies" USING btree ("updated_at");
  CREATE INDEX "vacancies_created_at_idx" ON "vacancies" USING btree ("created_at");
  CREATE UNIQUE INDEX "vacancies_locales_locale_parent_id_unique" ON "vacancies_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "vacancies_locales_parent_id_idx" ON "vacancies_locales" USING btree ("_parent_id");
  CREATE INDEX "vacancies_page_reasons_order_idx" ON "vacancies_page_reasons" USING btree ("_order");
  CREATE INDEX "vacancies_page_reasons_parent_id_idx" ON "vacancies_page_reasons" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "vacancies_page_reasons_locales_locale_parent_id_unique" ON "vacancies_page_reasons_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "vacancies_page_reasons_locales_parent_id_idx" ON "vacancies_page_reasons_locales" USING btree ("_parent_id");
  CREATE INDEX "vacancies_page_hero_image_idx" ON "vacancies_page" USING btree ("hero_image_id");
  CREATE INDEX "vacancies_page_why_image_idx" ON "vacancies_page" USING btree ("why_image_id");
  CREATE UNIQUE INDEX "vacancies_page_locales_locale_parent_id_unique" ON "vacancies_page_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "vacancies_page_locales_parent_id_idx" ON "vacancies_page_locales" USING btree ("_parent_id");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_vacancies_fk" FOREIGN KEY ("vacancies_id") REFERENCES "public"."vacancies"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_vacancies_id_idx" ON "payload_locked_documents_rels" USING btree ("vacancies_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "vacancies_sections" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies_sections_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies_page_reasons" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies_page_reasons_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies_page" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "vacancies_page_locales" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "vacancies_sections" CASCADE;
  DROP TABLE "vacancies_sections_locales" CASCADE;
  DROP TABLE "vacancies" CASCADE;
  DROP TABLE "vacancies_locales" CASCADE;
  DROP TABLE "vacancies_page_reasons" CASCADE;
  DROP TABLE "vacancies_page_reasons_locales" CASCADE;
  DROP TABLE "vacancies_page" CASCADE;
  DROP TABLE "vacancies_page_locales" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_vacancies_fk";
  
  ALTER TABLE "leads" ALTER COLUMN "type" SET DATA TYPE text;
  DROP TYPE "public"."enum_leads_type";
  CREATE TYPE "public"."enum_leads_type" AS ENUM('callback', 'ask-about-part', 'sto', 'buyout', 'car-order');
  ALTER TABLE "leads" ALTER COLUMN "type" SET DATA TYPE "public"."enum_leads_type" USING "type"::"public"."enum_leads_type";
  DROP INDEX "payload_locked_documents_rels_vacancies_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "vacancies_id";`)
}
