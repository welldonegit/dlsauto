import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * STAGE_RU_3 step 1 (owner 20.12) — `partTypes.name` becomes localized. EXPAND
 * half of an expand / contract pair:
 *  - up: create `part_types_locales`, copy every current `part_types.name` into
 *    its uk row BEFORE anything else changes, then only DROP NOT NULL on the old
 *    column (kept, so an old web/worker container still reads names during the
 *    rollout). Generated SQL had `DROP COLUMN "name"` — removed by hand.
 *  `name` is nullable: required in uk only (field validate), ru may be empty
 *  (fallback to uk) — owner 21.12.
 *  - down: put the uk name back into `part_types.name` (types created after up
 *    have NULL there), restore NOT NULL, drop the new table (ru names are lost —
 *    the minimal previous state).
 * CONTRACT (drop `part_types.name`) is a separate later release; the snapshot
 * `.json` already has no column, so that migration is written by hand
 * (`migrate:create` would say «No schema changes»). ROADMAP.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "part_types_locales" (
  	"name" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );

  INSERT INTO "part_types_locales" ("name", "_locale", "_parent_id")
    SELECT "name", 'uk', "id" FROM "part_types";

  ALTER TABLE "part_types_locales" ADD CONSTRAINT "part_types_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."part_types"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "part_types_locales_locale_parent_id_unique" ON "part_types_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "part_types_locales_parent_id_idx" ON "part_types_locales" USING btree ("_parent_id");
  ALTER TABLE "part_types" ALTER COLUMN "name" DROP NOT NULL;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   UPDATE "part_types" p SET "name" = l."name"
    FROM "part_types_locales" l
    WHERE l."_parent_id" = p."id" AND l."_locale" = 'uk';
  ALTER TABLE "part_types" ALTER COLUMN "name" SET NOT NULL;
  DROP TABLE "part_types_locales" CASCADE;`)
}
