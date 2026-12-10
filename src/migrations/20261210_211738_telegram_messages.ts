import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_telegram_messages_kind" AS ENUM('order', 'lead', 'review');
  CREATE TYPE "public"."enum_telegram_messages_status" AS ENUM('pending', 'sent', 'failed');
  CREATE TABLE "telegram_messages" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"kind" "enum_telegram_messages_kind" NOT NULL,
  	"ref_id" varchar NOT NULL,
  	"text" varchar NOT NULL,
  	"status" "enum_telegram_messages_status" DEFAULT 'pending' NOT NULL,
  	"attempts" numeric DEFAULT 0,
  	"next_attempt_at" timestamp(3) with time zone,
  	"sent_at" timestamp(3) with time zone,
  	"failed_at" timestamp(3) with time zone,
  	"last_error" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "telegram_messages_id" integer;
  CREATE UNIQUE INDEX "telegram_messages_key_idx" ON "telegram_messages" USING btree ("key");
  CREATE INDEX "telegram_messages_status_idx" ON "telegram_messages" USING btree ("status");
  CREATE INDEX "telegram_messages_next_attempt_at_idx" ON "telegram_messages" USING btree ("next_attempt_at");
  CREATE INDEX "telegram_messages_sent_at_idx" ON "telegram_messages" USING btree ("sent_at");
  CREATE INDEX "telegram_messages_failed_at_idx" ON "telegram_messages" USING btree ("failed_at");
  CREATE INDEX "telegram_messages_updated_at_idx" ON "telegram_messages" USING btree ("updated_at");
  CREATE INDEX "telegram_messages_created_at_idx" ON "telegram_messages" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_telegram_messages_fk" FOREIGN KEY ("telegram_messages_id") REFERENCES "public"."telegram_messages"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_telegram_messages_id_idx" ON "payload_locked_documents_rels" USING btree ("telegram_messages_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "telegram_messages" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "telegram_messages" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_telegram_messages_fk";
  
  DROP INDEX "payload_locked_documents_rels_telegram_messages_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "telegram_messages_id";
  DROP TYPE "public"."enum_telegram_messages_kind";
  DROP TYPE "public"."enum_telegram_messages_status";`)
}
