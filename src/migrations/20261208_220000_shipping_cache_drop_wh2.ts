import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Data only, no schema change (walk 19a, owner 08.12). Branch rows under
 * `<provider>:wh2:…` carry no parcel-locker flag; the code now reads `wh3`
 * (lockers flagged, «на відділення» lists them out). Runs once through the
 * migrate service; a clean DB has none. No .json snapshot on purpose.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   DELETE FROM "shipping_cache" WHERE "key" LIKE '%:wh2:%';`)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  // Cache rows — nothing to restore; the carriers refill the cache on demand.
}
