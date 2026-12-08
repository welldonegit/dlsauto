import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Data only, no schema change (walk 18, owner 08.12). Cache rows of the key
 * spaces the code no longer reads: `<provider>:cities:…` (walk 17 moved to
 * `cities2` — old rows could hold a carrier error stored as an empty list) and
 * `<provider>:wh:…` (walk 18 moved to `wh2` — old rows hold at most 500
 * branches). Runs once through the migrate service; a clean DB has none.
 * No .json snapshot on purpose: the schema snapshot stays the previous one.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   DELETE FROM "shipping_cache" WHERE "key" LIKE '%:cities:%' OR "key" LIKE '%:wh:%';`)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  // Cache rows — nothing to restore; the carriers refill the cache on demand.
}
