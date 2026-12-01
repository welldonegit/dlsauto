import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

import { slugify } from '../lib/rules/slug'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`ALTER TABLE "part_types" ADD COLUMN "slug" varchar;`)
  // Backfill slugs from the (non-localized) name so existing types resolve on the
  // «тип + модель» URL without a reseed. De-dup in case two names slugify alike.
  const res = await db.execute(sql`SELECT id, name FROM part_types ORDER BY id`)
  const rows = (res as unknown as { rows: { id: number; name: string }[] }).rows
  const seen = new Set<string>()
  for (const r of rows) {
    const base = slugify(r.name) || `type-${r.id}`
    let slug = base
    let n = 2
    while (seen.has(slug)) slug = `${base}-${n++}`
    seen.add(slug)
    await db.execute(sql`UPDATE part_types SET slug = ${slug} WHERE id = ${r.id}`)
  }
  await db.execute(
    sql`CREATE UNIQUE INDEX "part_types_slug_idx" ON "part_types" USING btree ("slug");`,
  )
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "part_types_slug_idx";
  ALTER TABLE "part_types" DROP COLUMN "slug";`)
}
