import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "feeds" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"prom_key" varchar,
  	"prom_new_since" timestamp(3) with time zone,
  	"google_key" varchar,
  	"google_new_since" timestamp(3) with time zone,
  	"keycrm_key" varchar,
  	"keycrm_new_since" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  `)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "feeds" CASCADE;`)
}
