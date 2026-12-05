-- Derbiler daha seyrek (kullanıcı isteği, 2026-12-05): sarı kart gerginlik yazmaz, kıl payı sonuç ve
-- son dakika golü +1 (önce +1 / +2 / +2). Simülasyonda kulüp başına ortalama ~1 derbi.
-- Admin bu ayarlardan birini elle değiştirdiyse satır yeni değere çekilir (işlem kaydına
-- `settings.update`, yapan: sistem). Maçlardan gelen gerginlik kalemleri yeni puanlarla yeniden
-- hesaplanır (kalemde maçtaki adet saklı): sarı kart kalemleri silinir, kıl payı ve son dakika golü
-- kalemi adet × 1 olur. Geçen sezondan devreden puan olduğu gibi kalır.
WITH "changed" AS (
  SELECT "key", "value" AS "old_value",
    CASE "key"
      WHEN 'derby.points.yellowCard' THEN '0'::jsonb
      WHEN 'derby.points.closeResult' THEN '1'::jsonb
      WHEN 'derby.points.lateGoal' THEN '1'::jsonb
    END AS "new_value"
  FROM "settings"
  WHERE "key" IN ('derby.points.yellowCard', 'derby.points.closeResult', 'derby.points.lateGoal')
),
"updated" AS (
  UPDATE "settings" AS "s"
  SET "value" = "c"."new_value", "updated_at" = now()
  FROM "changed" AS "c"
  WHERE "s"."key" = "c"."key" AND "s"."value" IS DISTINCT FROM "c"."new_value"
  RETURNING "s"."key", "c"."old_value", "c"."new_value"
)
INSERT INTO "audit_log" ("actor_user_id", "actor_email", "action", "target", "before", "after")
SELECT NULL, NULL, 'settings.update', "key", jsonb_build_object('value', "old_value"),
  jsonb_build_object('value', "new_value")
FROM "updated";
--> statement-breakpoint
DELETE FROM "rivalry_entries" WHERE "reason" = 'yellowCard' AND "fixture_id" IS NOT NULL;
--> statement-breakpoint
UPDATE "rivalry_entries" SET "points" = "count"
WHERE "reason" IN ('closeResult', 'lateGoal') AND "fixture_id" IS NOT NULL AND "points" <> "count";
