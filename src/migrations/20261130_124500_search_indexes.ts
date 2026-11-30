import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Search infrastructure (DEV_CONTEXT §7, ADR 002, STAGE_4):
 *  - extensions `unaccent` + `pg_trgm`;
 *  - a `dls_search` text-search config = `simple` + the `unaccent` dictionary, so
 *    `to_tsvector('dls_search', …)` / `to_tsquery('dls_search', …)` fold accents on
 *    BOTH sides and the two-arg form stays IMMUTABLE (indexable);
 *  - `dls_normalize_number(text)` — the SQL twin of `normalizeOem` in
 *    `src/lib/rules/oem.ts` (lower-case, strip spaces/hyphens/dots), used to index
 *    and query the SKU;
 *  - GIN indexes: full-text over name+keywords+description (products_locales),
 *    trigram over the name (typo tolerance), trigram over the normalized OEM/cross
 *    numbers (products_texts.text), and btree+trigram over the normalized SKU.
 *
 * Chain runs on an empty DB via `pnpm db:migrate` (`IF NOT EXISTS` throughout).
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    CREATE EXTENSION IF NOT EXISTS unaccent;
    CREATE EXTENSION IF NOT EXISTS pg_trgm;

    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'dls_search') THEN
        CREATE TEXT SEARCH CONFIGURATION dls_search ( COPY = simple );
        ALTER TEXT SEARCH CONFIGURATION dls_search
          ALTER MAPPING FOR
            asciiword, asciihword, hword_asciipart,
            word, hword, hword_part,
            numword, numhword, hword_numpart
          WITH unaccent, simple;
      END IF;
    END
    $$;

    -- POSIX class (no backslashes — a JS template literal would eat \s/\-); matches
    -- the TS normalizeOem: lower-case, strip whitespace, dots, hyphens.
    CREATE OR REPLACE FUNCTION dls_normalize_number(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      PARALLEL SAFE
      AS $$ SELECT regexp_replace(lower($1), '[[:space:].-]+', '', 'g') $$;

    CREATE INDEX IF NOT EXISTS "products_locales_fts_idx"
      ON "products_locales"
      USING gin (to_tsvector('dls_search',
        coalesce("name", '') || ' ' ||
        coalesce("search_keywords", '') || ' ' ||
        coalesce("description"::text, '')));

    CREATE INDEX IF NOT EXISTS "products_locales_name_trgm_idx"
      ON "products_locales"
      USING gin (lower(coalesce("name", '')) gin_trgm_ops);

    CREATE INDEX IF NOT EXISTS "products_texts_text_trgm_idx"
      ON "products_texts"
      USING gin ("text" gin_trgm_ops);

    CREATE INDEX IF NOT EXISTS "products_texts_text_idx"
      ON "products_texts"
      USING btree ("text");

    CREATE INDEX IF NOT EXISTS "products_sku_norm_idx"
      ON "products"
      USING btree (dls_normalize_number("sku"));

    CREATE INDEX IF NOT EXISTS "products_sku_norm_trgm_idx"
      ON "products"
      USING gin (dls_normalize_number("sku") gin_trgm_ops);
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Keep the shared extensions; drop only what this migration created.
  await db.execute(sql`
    DROP INDEX IF EXISTS "products_sku_norm_trgm_idx";
    DROP INDEX IF EXISTS "products_sku_norm_idx";
    DROP INDEX IF EXISTS "products_texts_text_idx";
    DROP INDEX IF EXISTS "products_texts_text_trgm_idx";
    DROP INDEX IF EXISTS "products_locales_name_trgm_idx";
    DROP INDEX IF EXISTS "products_locales_fts_idx";
    DROP FUNCTION IF EXISTS dls_normalize_number(text);
    DROP TEXT SEARCH CONFIGURATION IF EXISTS dls_search;
  `)
}
