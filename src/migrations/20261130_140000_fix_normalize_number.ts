import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Fix `dls_normalize_number` (STAGE_4): the previous body used `'[\s.\-]+'`, but a
 * JS template literal drops the unknown `\s`/`\-` escapes, so Postgres received
 * `'[s.-]+'` — it stripped the letter «s» and KEPT whitespace, diverging from the
 * TS `normalizeOem`. Replace with a POSIX class `[[:space:].-]+` (no backslashes),
 * matching `normalizeOem` exactly (lower-case; strip whitespace, dots, hyphens).
 * The two SKU functional indexes store the old values, so drop and recreate them.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "products_sku_norm_trgm_idx";
    DROP INDEX IF EXISTS "products_sku_norm_idx";

    CREATE OR REPLACE FUNCTION dls_normalize_number(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      PARALLEL SAFE
      AS $$ SELECT regexp_replace(lower($1), '[[:space:].-]+', '', 'g') $$;

    CREATE INDEX IF NOT EXISTS "products_sku_norm_idx"
      ON "products"
      USING btree (dls_normalize_number("sku"));

    CREATE INDEX IF NOT EXISTS "products_sku_norm_trgm_idx"
      ON "products"
      USING gin (dls_normalize_number("sku") gin_trgm_ops);
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Restore the previous (escaped-away) body — kept only for a clean rollback.
  await db.execute(sql`
    DROP INDEX IF EXISTS "products_sku_norm_trgm_idx";
    DROP INDEX IF EXISTS "products_sku_norm_idx";

    CREATE OR REPLACE FUNCTION dls_normalize_number(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      PARALLEL SAFE
      AS $$ SELECT regexp_replace(lower($1), '[s.-]+', '', 'g') $$;

    CREATE INDEX IF NOT EXISTS "products_sku_norm_idx"
      ON "products"
      USING btree (dls_normalize_number("sku"));

    CREATE INDEX IF NOT EXISTS "products_sku_norm_trgm_idx"
      ON "products"
      USING gin (dls_normalize_number("sku") gin_trgm_ops);
  `)
}
