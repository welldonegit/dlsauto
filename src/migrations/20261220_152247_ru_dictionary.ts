import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "ru_dictionary" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"term" varchar NOT NULL,
  	"replacement" varchar,
  	"published" boolean DEFAULT true,
  	"product_count" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "ru_dictionary_id" integer;
  CREATE UNIQUE INDEX "ru_dictionary_term_idx" ON "ru_dictionary" USING btree ("term");
  CREATE INDEX "ru_dictionary_updated_at_idx" ON "ru_dictionary" USING btree ("updated_at");
  CREATE INDEX "ru_dictionary_created_at_idx" ON "ru_dictionary" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_ru_dictionary_fk" FOREIGN KEY ("ru_dictionary_id") REFERENCES "public"."ru_dictionary"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_ru_dictionary_id_idx" ON "payload_locked_documents_rels" USING btree ("ru_dictionary_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "ru_dictionary" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "ru_dictionary" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_ru_dictionary_fk";
  
  DROP INDEX "payload_locked_documents_rels_ru_dictionary_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "ru_dictionary_id";`)
}
