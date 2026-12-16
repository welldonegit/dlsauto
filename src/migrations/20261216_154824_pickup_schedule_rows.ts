import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_pickup_points_schedule_days" AS ENUM('1', '2', '3', '4', '5', '6', '7');
  CREATE TABLE "pickup_points_schedule_days" (
  	"order" integer NOT NULL,
  	"parent_id" varchar NOT NULL,
  	"value" "enum_pickup_points_schedule_days",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "pickup_points_schedule" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"opens" varchar NOT NULL,
  	"closes" varchar NOT NULL
  );
  
  ALTER TABLE "pickup_points_schedule_days" ADD CONSTRAINT "pickup_points_schedule_days_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."pickup_points_schedule"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pickup_points_schedule" ADD CONSTRAINT "pickup_points_schedule_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pickup_points"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "pickup_points_schedule_days_order_idx" ON "pickup_points_schedule_days" USING btree ("order");
  CREATE INDEX "pickup_points_schedule_days_parent_idx" ON "pickup_points_schedule_days" USING btree ("parent_id");
  CREATE INDEX "pickup_points_schedule_order_idx" ON "pickup_points_schedule" USING btree ("_order");
  CREATE INDEX "pickup_points_schedule_parent_id_idx" ON "pickup_points_schedule" USING btree ("_parent_id");
  -- Data: the current weekday range + hours of each point → one row (owner 16.12).
  -- A point without hours (Дніпро) gets no rows → «графік уточнюється», as before.
  INSERT INTO "pickup_points_schedule" ("_order", "_parent_id", "id", "opens", "closes")
  SELECT 1, p."id", substr(md5(p."id"::text || random()::text || clock_timestamp()::text), 1, 24),
    floor(p."schedule_open_hour")::int::text || ':00', floor(p."schedule_close_hour")::int::text || ':00'
  FROM "pickup_points" p
  WHERE p."schedule_open_hour" IS NOT NULL AND p."schedule_close_hour" IS NOT NULL;
  INSERT INTO "pickup_points_schedule_days" ("order", "parent_id", "value")
  SELECT d - coalesce(p."schedule_day_from"::text::int, 1) + 1, s."id", d::text::"enum_pickup_points_schedule_days"
  FROM "pickup_points_schedule" s
  JOIN "pickup_points" p ON p."id" = s."_parent_id"
  CROSS JOIN LATERAL generate_series(coalesce(p."schedule_day_from"::text::int, 1), coalesce(p."schedule_day_to"::text::int, 6)) AS d;
  ALTER TABLE "pickup_points" DROP COLUMN "schedule_day_from";
  ALTER TABLE "pickup_points" DROP COLUMN "schedule_day_to";
  ALTER TABLE "pickup_points" DROP COLUMN "schedule_open_hour";
  ALTER TABLE "pickup_points" DROP COLUMN "schedule_close_hour";
  DROP TYPE "public"."enum_pickup_points_schedule_day_from";
  DROP TYPE "public"."enum_pickup_points_schedule_day_to";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_pickup_points_schedule_day_from" AS ENUM('1', '2', '3', '4', '5', '6', '7');
  CREATE TYPE "public"."enum_pickup_points_schedule_day_to" AS ENUM('1', '2', '3', '4', '5', '6', '7');
  ALTER TABLE "pickup_points" ADD COLUMN "schedule_day_from" "enum_pickup_points_schedule_day_from" DEFAULT '1';
  ALTER TABLE "pickup_points" ADD COLUMN "schedule_day_to" "enum_pickup_points_schedule_day_to" DEFAULT '6';
  ALTER TABLE "pickup_points" ADD COLUMN "schedule_open_hour" numeric DEFAULT 9;
  ALTER TABLE "pickup_points" ADD COLUMN "schedule_close_hour" numeric DEFAULT 18;
  -- Data back: one range of the old shape can hold only the first row (its first
  -- and last day, its hours); other rows are lost on the way down.
  UPDATE "pickup_points" p SET
    "schedule_day_from" = r."day_from"::text::"enum_pickup_points_schedule_day_from",
    "schedule_day_to" = r."day_to"::text::"enum_pickup_points_schedule_day_to",
    "schedule_open_hour" = split_part(r."opens", ':', 1)::numeric,
    "schedule_close_hour" = split_part(r."closes", ':', 1)::numeric
  FROM (
    SELECT DISTINCT ON (s."_parent_id") s."_parent_id", s."opens", s."closes",
      (SELECT min(d."value"::text::int) FROM "pickup_points_schedule_days" d WHERE d."parent_id" = s."id") AS "day_from",
      (SELECT max(d."value"::text::int) FROM "pickup_points_schedule_days" d WHERE d."parent_id" = s."id") AS "day_to"
    FROM "pickup_points_schedule" s
    ORDER BY s."_parent_id", s."_order"
  ) r
  WHERE r."_parent_id" = p."id";
  UPDATE "pickup_points" p SET "schedule_open_hour" = NULL, "schedule_close_hour" = NULL
  WHERE NOT EXISTS (SELECT 1 FROM "pickup_points_schedule" s WHERE s."_parent_id" = p."id");
  DROP TABLE "pickup_points_schedule_days" CASCADE;
  DROP TABLE "pickup_points_schedule" CASCADE;
  DROP TYPE "public"."enum_pickup_points_schedule_days";`)
}
