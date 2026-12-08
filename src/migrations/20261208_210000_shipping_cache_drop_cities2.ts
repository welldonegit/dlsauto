import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Data only, no schema change (walk 19, owner 08.12). City rows under
 * `<provider>:cities2:…` hold Nova Poshta's own order; the code now reads
 * `cities3` («місто» first). Runs once through the migrate service; a clean DB
 * has none. No .json snapshot on purpose: the schema snapshot stays as is.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   DELETE FROM "shipping_cache" WHERE "key" LIKE '%:cities2:%';`)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  // Cache rows — nothing to restore; the carriers refill the cache on demand.
}
