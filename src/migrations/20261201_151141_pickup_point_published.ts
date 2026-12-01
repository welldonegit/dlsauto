import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ALTER COLUMN "home_description" SET DEFAULT 'Інтернет-магазин вживаних автозапчастин із власної розбірки. Перевірені деталі з фото, гарантія, відправка в день замовлення. Запоріжжя.';
  ALTER TABLE "seo_locales" ALTER COLUMN "category_description" SET DEFAULT 'Вживані деталі категорії «{category}» з власної розбірки DLSAuto. {count} — перевірені, з фото, гарантія. Запоріжжя.';
  ALTER TABLE "seo_locales" ALTER COLUMN "page_description" SET DEFAULT 'Вживані автозапчастини з власної розбірки DLSAuto — Запоріжжя.';
  ALTER TABLE "pickup_points" ADD COLUMN "published" boolean DEFAULT false;`)
  // Keep existing points live after the column is added (they were shown
  // before), then unpublish Дніпро — planned, not operating yet (01.12).
  await db.execute(sql`UPDATE "pickup_points" SET "published" = true;`)
  await db.execute(sql`
    UPDATE "pickup_points" SET "published" = false
    WHERE "id" IN (
      SELECT "_parent_id" FROM "pickup_points_locales"
      WHERE "_locale" = 'uk' AND "name" = 'Дніпро'
    );`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "seo_locales" ALTER COLUMN "home_description" SET DEFAULT 'Інтернет-магазин вживаних автозапчастин із власної розбірки. Перевірені деталі з фото, гарантія, відправка в день замовлення. Запоріжжя та Дніпро.';
  ALTER TABLE "seo_locales" ALTER COLUMN "category_description" SET DEFAULT 'Вживані деталі категорії «{category}» з власної розбірки DLSAuto. {count} — перевірені, з фото, гарантія. Запоріжжя та Дніпро.';
  ALTER TABLE "seo_locales" ALTER COLUMN "page_description" SET DEFAULT 'Вживані автозапчастини з власної розбірки DLSAuto — Запоріжжя та Дніпро.';
  ALTER TABLE "pickup_points" DROP COLUMN "published";`)
}
