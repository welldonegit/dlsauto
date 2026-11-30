import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_products_review_reasons" AS ENUM('markup', 'no_photo', 'price_from', 'currency', 'on_order', 'model', 'model_unknown_gen');
  CREATE TYPE "public"."enum_shipping_cache_provider" AS ENUM('np', 'delivery');
  CREATE TYPE "public"."enum_shipping_cache_kind" AS ENUM('cities', 'warehouses');
  CREATE TABLE "products_review_reasons" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_products_review_reasons",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "shipping_cache" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"provider" "enum_shipping_cache_provider",
  	"kind" "enum_shipping_cache_kind",
  	"data" jsonb,
  	"fetched_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "products" ADD COLUMN "needs_review" boolean DEFAULT false;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "shipping_cache_id" integer;
  ALTER TABLE "products_review_reasons" ADD CONSTRAINT "products_review_reasons_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "products_review_reasons_order_idx" ON "products_review_reasons" USING btree ("order");
  CREATE INDEX "products_review_reasons_parent_idx" ON "products_review_reasons" USING btree ("parent_id");
  CREATE UNIQUE INDEX "shipping_cache_key_idx" ON "shipping_cache" USING btree ("key");
  CREATE INDEX "shipping_cache_updated_at_idx" ON "shipping_cache" USING btree ("updated_at");
  CREATE INDEX "shipping_cache_created_at_idx" ON "shipping_cache" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_shipping_cache_fk" FOREIGN KEY ("shipping_cache_id") REFERENCES "public"."shipping_cache"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "products_needs_review_idx" ON "products" USING btree ("needs_review");
  CREATE INDEX "payload_locked_documents_rels_shipping_cache_id_idx" ON "payload_locked_documents_rels" USING btree ("shipping_cache_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "products_review_reasons" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "shipping_cache" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "products_review_reasons" CASCADE;
  DROP TABLE "shipping_cache" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_shipping_cache_fk";
  
  DROP INDEX "products_needs_review_idx";
  DROP INDEX "payload_locked_documents_rels_shipping_cache_id_idx";
  ALTER TABLE "products" DROP COLUMN "needs_review";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "shipping_cache_id";
  DROP TYPE "public"."enum_products_review_reasons";
  DROP TYPE "public"."enum_shipping_cache_provider";
  DROP TYPE "public"."enum_shipping_cache_kind";`)
}
