import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "price_pause" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"items" jsonb,
  	"found_at" timestamp(3) with time zone,
  	"applied_at" timestamp(3) with time zone,
  	"applied_count" numeric,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  `)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "price_pause" CASCADE;`)
}
