import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_keycrm_checks_kind" AS ENUM('check', 'link', 'file');
  CREATE TYPE "public"."enum_keycrm_checks_state" AS ENUM('queued', 'running', 'done', 'failed');
  CREATE TYPE "public"."enum_keycrm_transfers_path" AS ENUM('api', 'file');
  CREATE TYPE "public"."enum_keycrm_transfers_stage" AS ENUM('queued', 'create_requested', 'created', 'stock_requested', 'stock_written', 'done', 'cancelled');
  CREATE TABLE "keycrm_checks" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"kind" "enum_keycrm_checks_kind" NOT NULL,
  	"state" "enum_keycrm_checks_state" DEFAULT 'queued' NOT NULL,
  	"author_id" integer,
  	"batch_id" integer,
  	"started_at" timestamp(3) with time zone,
  	"finished_at" timestamp(3) with time zone,
  	"result" jsonb,
  	"error" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "keycrm_file_exports" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"check_id" integer,
  	"author_id" integer,
  	"batch_id" integer,
  	"read_at" timestamp(3) with time zone NOT NULL,
  	"count" numeric,
  	"items" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "keycrm_transfers" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"product_id" integer NOT NULL,
  	"path" "enum_keycrm_transfers_path" NOT NULL,
  	"stage" "enum_keycrm_transfers_stage" DEFAULT 'queued' NOT NULL,
  	"stage_at" timestamp(3) with time zone,
  	"keycrm_product_id" numeric,
  	"keycrm_offer_id" numeric,
  	"sent_quantity" numeric,
  	"attempts" numeric DEFAULT 0,
  	"next_attempt_at" timestamp(3) with time zone,
  	"first_queued_at" timestamp(3) with time zone,
  	"last_error" varchar,
  	"file_export_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "keycrm_checks_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "keycrm_file_exports_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "keycrm_transfers_id" integer;
  ALTER TABLE "keycrm_checks" ADD CONSTRAINT "keycrm_checks_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "keycrm_checks" ADD CONSTRAINT "keycrm_checks_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "keycrm_file_exports" ADD CONSTRAINT "keycrm_file_exports_check_id_keycrm_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."keycrm_checks"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "keycrm_file_exports" ADD CONSTRAINT "keycrm_file_exports_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "keycrm_file_exports" ADD CONSTRAINT "keycrm_file_exports_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "keycrm_transfers" ADD CONSTRAINT "keycrm_transfers_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "keycrm_transfers" ADD CONSTRAINT "keycrm_transfers_file_export_id_keycrm_file_exports_id_fk" FOREIGN KEY ("file_export_id") REFERENCES "public"."keycrm_file_exports"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "keycrm_checks_state_idx" ON "keycrm_checks" USING btree ("state");
  -- One KeyCRM task at a time (double click, second tab): see KeycrmChecks.ts.
  CREATE UNIQUE INDEX "keycrm_checks_one_active" ON "keycrm_checks" USING btree ((true)) WHERE "state" IN ('queued', 'running');
  CREATE INDEX "keycrm_checks_author_idx" ON "keycrm_checks" USING btree ("author_id");
  CREATE INDEX "keycrm_checks_batch_idx" ON "keycrm_checks" USING btree ("batch_id");
  CREATE INDEX "keycrm_checks_updated_at_idx" ON "keycrm_checks" USING btree ("updated_at");
  CREATE INDEX "keycrm_checks_created_at_idx" ON "keycrm_checks" USING btree ("created_at");
  CREATE INDEX "keycrm_file_exports_check_idx" ON "keycrm_file_exports" USING btree ("check_id");
  CREATE INDEX "keycrm_file_exports_author_idx" ON "keycrm_file_exports" USING btree ("author_id");
  CREATE INDEX "keycrm_file_exports_batch_idx" ON "keycrm_file_exports" USING btree ("batch_id");
  CREATE INDEX "keycrm_file_exports_updated_at_idx" ON "keycrm_file_exports" USING btree ("updated_at");
  CREATE INDEX "keycrm_file_exports_created_at_idx" ON "keycrm_file_exports" USING btree ("created_at");
  CREATE UNIQUE INDEX "keycrm_transfers_product_idx" ON "keycrm_transfers" USING btree ("product_id");
  CREATE INDEX "keycrm_transfers_stage_idx" ON "keycrm_transfers" USING btree ("stage");
  CREATE INDEX "keycrm_transfers_file_export_idx" ON "keycrm_transfers" USING btree ("file_export_id");
  CREATE INDEX "keycrm_transfers_updated_at_idx" ON "keycrm_transfers" USING btree ("updated_at");
  CREATE INDEX "keycrm_transfers_created_at_idx" ON "keycrm_transfers" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_keycrm_checks_fk" FOREIGN KEY ("keycrm_checks_id") REFERENCES "public"."keycrm_checks"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_keycrm_file_exports_fk" FOREIGN KEY ("keycrm_file_exports_id") REFERENCES "public"."keycrm_file_exports"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_keycrm_transfers_fk" FOREIGN KEY ("keycrm_transfers_id") REFERENCES "public"."keycrm_transfers"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_keycrm_checks_id_idx" ON "payload_locked_documents_rels" USING btree ("keycrm_checks_id");
  CREATE INDEX "payload_locked_documents_rels_keycrm_file_exports_id_idx" ON "payload_locked_documents_rels" USING btree ("keycrm_file_exports_id");
  CREATE INDEX "payload_locked_documents_rels_keycrm_transfers_id_idx" ON "payload_locked_documents_rels" USING btree ("keycrm_transfers_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "keycrm_checks" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "keycrm_file_exports" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "keycrm_transfers" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "keycrm_checks" CASCADE;
  DROP TABLE "keycrm_file_exports" CASCADE;
  DROP TABLE "keycrm_transfers" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_keycrm_checks_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_keycrm_file_exports_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_keycrm_transfers_fk";
  
  DROP INDEX "payload_locked_documents_rels_keycrm_checks_id_idx";
  DROP INDEX "payload_locked_documents_rels_keycrm_file_exports_id_idx";
  DROP INDEX "payload_locked_documents_rels_keycrm_transfers_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "keycrm_checks_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "keycrm_file_exports_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "keycrm_transfers_id";
  DROP TYPE "public"."enum_keycrm_checks_kind";
  DROP TYPE "public"."enum_keycrm_checks_state";
  DROP TYPE "public"."enum_keycrm_transfers_path";
  DROP TYPE "public"."enum_keycrm_transfers_stage";`)
}
