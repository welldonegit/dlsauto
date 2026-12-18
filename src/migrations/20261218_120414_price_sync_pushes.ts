import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// product_id is NOT NULL: a deleted product takes its row with it (cascade,
// as keycrm_transfers) — the generated «set null» would block the delete.
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_price_pushes_status" AS ENUM('pending', 'sent', 'failed');
  CREATE TABLE "price_pushes" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"product_id" integer NOT NULL,
  	"status" "enum_price_pushes_status" DEFAULT 'pending' NOT NULL,
  	"attempts" numeric DEFAULT 0,
  	"next_attempt_at" timestamp(3) with time zone,
  	"sent_price" numeric,
  	"sent_at" timestamp(3) with time zone,
  	"last_error" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "price_pushes_id" integer;
  ALTER TABLE "price_pushes" ADD CONSTRAINT "price_pushes_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "price_pushes_product_idx" ON "price_pushes" USING btree ("product_id");
  CREATE INDEX "price_pushes_status_idx" ON "price_pushes" USING btree ("status");
  CREATE INDEX "price_pushes_next_attempt_at_idx" ON "price_pushes" USING btree ("next_attempt_at");
  CREATE INDEX "price_pushes_updated_at_idx" ON "price_pushes" USING btree ("updated_at");
  CREATE INDEX "price_pushes_created_at_idx" ON "price_pushes" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_price_pushes_fk" FOREIGN KEY ("price_pushes_id") REFERENCES "public"."price_pushes"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_price_pushes_id_idx" ON "payload_locked_documents_rels" USING btree ("price_pushes_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "price_pushes" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "price_pushes" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_price_pushes_fk";
  
  DROP INDEX "payload_locked_documents_rels_price_pushes_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "price_pushes_id";
  DROP TYPE "public"."enum_price_pushes_status";`)
}
