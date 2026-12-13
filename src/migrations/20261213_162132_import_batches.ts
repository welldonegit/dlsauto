import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_import_batches_status" AS ENUM('uploading', 'review', 'creating', 'done', 'cancelled');
  CREATE TYPE "public"."enum_import_batches_template" AS ENUM('v4', 'v5', 'site');
  CREATE TYPE "public"."enum_import_uploads_kind" AS ENUM('table', 'archive');
  CREATE TYPE "public"."enum_import_uploads_state" AS ENUM('uploading', 'received', 'checking', 'complete', 'rejected');
  CREATE TYPE "public"."enum_import_rows_kind" AS ENUM('new', 'update', 'skip');
  CREATE TYPE "public"."enum_import_rows_outcome" AS ENUM('created', 'updated', 'unchanged', 'changed', 'error');
  CREATE TYPE "public"."enum_import_photos_role" AS ENUM('main', 'extra', 'defect');
  CREATE TYPE "public"."enum_import_photos_state" AS ENUM('queued', 'processing', 'done', 'error');
  CREATE TABLE "import_batches" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"status" "enum_import_batches_status" DEFAULT 'uploading' NOT NULL,
  	"active" boolean DEFAULT true,
  	"author_id" integer,
  	"template" "enum_import_batches_template",
  	"new_arrivals" boolean DEFAULT true,
  	"last_activity_at" timestamp(3) with time zone,
  	"archive_notes" jsonb,
  	"totals" jsonb,
  	"cancelled_at" timestamp(3) with time zone,
  	"cancelled_by_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "import_uploads" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"batch_id" integer NOT NULL,
  	"kind" "enum_import_uploads_kind" NOT NULL,
  	"file_name" varchar NOT NULL,
  	"size" numeric NOT NULL,
  	"last_modified" numeric,
  	"head_sha256" varchar,
  	"received_bytes" numeric DEFAULT 0,
  	"sha256" varchar,
  	"state" "enum_import_uploads_state" DEFAULT 'uploading' NOT NULL,
  	"reject_reason" varchar,
  	"check_started_at" timestamp(3) with time zone,
  	"catalog" jsonb,
  	"entries" numeric,
  	"unpacked_bytes" numeric,
  	"file_removed" boolean DEFAULT false,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "import_rows" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"batch_id" integer NOT NULL,
  	"sheet" varchar NOT NULL,
  	"row_number" numeric NOT NULL,
  	"raw" jsonb NOT NULL,
  	"row_key" varchar,
  	"kind" "enum_import_rows_kind",
  	"data" jsonb,
  	"errors" jsonb,
  	"warnings" jsonb,
  	"folder" varchar,
  	"photo_files" jsonb,
  	"similar_to" jsonb,
  	"confirmed" boolean DEFAULT false,
  	"diff" jsonb,
  	"diff_base_updated_at" timestamp(3) with time zone,
  	"outcome" "enum_import_rows_outcome",
  	"outcome_text" varchar,
  	"product_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "import_photos" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"batch_id" integer NOT NULL,
  	"row_id" integer,
  	"product_id" integer,
  	"upload_id" integer,
  	"entry_name" varchar NOT NULL,
  	"role" "enum_import_photos_role" NOT NULL,
  	"order" numeric,
  	"state" "enum_import_photos_state" DEFAULT 'queued' NOT NULL,
  	"attempts" numeric DEFAULT 0,
  	"error" varchar,
  	"media_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "products" ADD COLUMN "import_batch_id" integer;
  ALTER TABLE "products" ADD COLUMN "import_key" varchar;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "import_batches_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "import_uploads_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "import_rows_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "import_photos_id" integer;
  ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_uploads" ADD CONSTRAINT "import_uploads_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_photos" ADD CONSTRAINT "import_photos_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_photos" ADD CONSTRAINT "import_photos_row_id_import_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "public"."import_rows"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_photos" ADD CONSTRAINT "import_photos_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_photos" ADD CONSTRAINT "import_photos_upload_id_import_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."import_uploads"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "import_photos" ADD CONSTRAINT "import_photos_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "import_batches_status_idx" ON "import_batches" USING btree ("status");
  CREATE INDEX "import_batches_active_idx" ON "import_batches" USING btree ("active");
  CREATE INDEX "import_batches_author_idx" ON "import_batches" USING btree ("author_id");
  CREATE INDEX "import_batches_cancelled_by_idx" ON "import_batches" USING btree ("cancelled_by_id");
  CREATE INDEX "import_batches_updated_at_idx" ON "import_batches" USING btree ("updated_at");
  CREATE INDEX "import_batches_created_at_idx" ON "import_batches" USING btree ("created_at");
  CREATE INDEX "import_uploads_batch_idx" ON "import_uploads" USING btree ("batch_id");
  CREATE INDEX "import_uploads_state_idx" ON "import_uploads" USING btree ("state");
  CREATE INDEX "import_uploads_updated_at_idx" ON "import_uploads" USING btree ("updated_at");
  CREATE INDEX "import_uploads_created_at_idx" ON "import_uploads" USING btree ("created_at");
  CREATE INDEX "import_rows_batch_idx" ON "import_rows" USING btree ("batch_id");
  CREATE INDEX "import_rows_row_key_idx" ON "import_rows" USING btree ("row_key");
  CREATE INDEX "import_rows_product_idx" ON "import_rows" USING btree ("product_id");
  CREATE INDEX "import_rows_updated_at_idx" ON "import_rows" USING btree ("updated_at");
  CREATE INDEX "import_rows_created_at_idx" ON "import_rows" USING btree ("created_at");
  CREATE INDEX "import_photos_batch_idx" ON "import_photos" USING btree ("batch_id");
  CREATE INDEX "import_photos_row_idx" ON "import_photos" USING btree ("row_id");
  CREATE INDEX "import_photos_product_idx" ON "import_photos" USING btree ("product_id");
  CREATE INDEX "import_photos_upload_idx" ON "import_photos" USING btree ("upload_id");
  CREATE INDEX "import_photos_state_idx" ON "import_photos" USING btree ("state");
  CREATE INDEX "import_photos_media_idx" ON "import_photos" USING btree ("media_id");
  CREATE INDEX "import_photos_updated_at_idx" ON "import_photos" USING btree ("updated_at");
  CREATE INDEX "import_photos_created_at_idx" ON "import_photos" USING btree ("created_at");
  ALTER TABLE "products" ADD CONSTRAINT "products_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_import_batches_fk" FOREIGN KEY ("import_batches_id") REFERENCES "public"."import_batches"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_import_uploads_fk" FOREIGN KEY ("import_uploads_id") REFERENCES "public"."import_uploads"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_import_rows_fk" FOREIGN KEY ("import_rows_id") REFERENCES "public"."import_rows"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_import_photos_fk" FOREIGN KEY ("import_photos_id") REFERENCES "public"."import_photos"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "products_import_batch_idx" ON "products" USING btree ("import_batch_id");
  CREATE UNIQUE INDEX "products_import_key_idx" ON "products" USING btree ("import_key");
  CREATE INDEX "payload_locked_documents_rels_import_batches_id_idx" ON "payload_locked_documents_rels" USING btree ("import_batches_id");
  CREATE INDEX "payload_locked_documents_rels_import_uploads_id_idx" ON "payload_locked_documents_rels" USING btree ("import_uploads_id");
  CREATE INDEX "payload_locked_documents_rels_import_rows_id_idx" ON "payload_locked_documents_rels" USING btree ("import_rows_id");
  CREATE INDEX "payload_locked_documents_rels_import_photos_id_idx" ON "payload_locked_documents_rels" USING btree ("import_photos_id");`)
  // «One active import» (ARCH §4.5): only one batch may hold active = true.
  // Payload cannot declare a partial index, so it is SQL here; the schema
  // snapshot does not know it, and later diffs leave it alone.
  await db.execute(sql`
  CREATE UNIQUE INDEX "import_batches_one_active" ON "import_batches" USING btree ("active") WHERE "active";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "import_batches" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "import_uploads" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "import_rows" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "import_photos" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "import_batches" CASCADE;
  DROP TABLE "import_uploads" CASCADE;
  DROP TABLE "import_rows" CASCADE;
  DROP TABLE "import_photos" CASCADE;
  ALTER TABLE "products" DROP CONSTRAINT "products_import_batch_id_import_batches_id_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_import_batches_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_import_uploads_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_import_rows_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_import_photos_fk";
  
  DROP INDEX "products_import_batch_idx";
  DROP INDEX "products_import_key_idx";
  DROP INDEX "payload_locked_documents_rels_import_batches_id_idx";
  DROP INDEX "payload_locked_documents_rels_import_uploads_id_idx";
  DROP INDEX "payload_locked_documents_rels_import_rows_id_idx";
  DROP INDEX "payload_locked_documents_rels_import_photos_id_idx";
  ALTER TABLE "products" DROP COLUMN "import_batch_id";
  ALTER TABLE "products" DROP COLUMN "import_key";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "import_batches_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "import_uploads_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "import_rows_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "import_photos_id";
  DROP TYPE "public"."enum_import_batches_status";
  DROP TYPE "public"."enum_import_batches_template";
  DROP TYPE "public"."enum_import_uploads_kind";
  DROP TYPE "public"."enum_import_uploads_state";
  DROP TYPE "public"."enum_import_rows_kind";
  DROP TYPE "public"."enum_import_rows_outcome";
  DROP TYPE "public"."enum_import_photos_role";
  DROP TYPE "public"."enum_import_photos_state";`)
}
