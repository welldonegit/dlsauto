import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "pages_blocks_hero" ADD COLUMN "mobile_background_id" integer;
  ALTER TABLE "pages_blocks_hero" ADD CONSTRAINT "pages_blocks_hero_mobile_background_id_media_id_fk" FOREIGN KEY ("mobile_background_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "pages_blocks_hero_mobile_background_idx" ON "pages_blocks_hero" USING btree ("mobile_background_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "pages_blocks_hero" DROP CONSTRAINT "pages_blocks_hero_mobile_background_id_media_id_fk";
  
  DROP INDEX "pages_blocks_hero_mobile_background_idx";
  ALTER TABLE "pages_blocks_hero" DROP COLUMN "mobile_background_id";`)
}
