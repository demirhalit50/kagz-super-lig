-- Güçlü başlangıç kadroları (Halit kararı, 2026-12-05): bot güçleri, PO ortalaması, genç
-- potansiyelleri ve taban fiyatın MY tabanı yükseldi. Satırı olmayan ayar yeni varsayılanı
-- kendiliğinden kullanır; admin bu ayarlardan birini elle değiştirdiyse satır yeni değere çekilir
-- (nesne ayarlarında yalnızca değişen alan). Her değişiklik işlem kaydına `settings.update` olarak
-- yazılır (yapan: sistem).
WITH "changed" AS (
  SELECT "key", "value" AS "old_value",
    CASE "key"
      WHEN 'bot.strength.veryWeak' THEN '55'::jsonb
      WHEN 'bot.strength.weak' THEN '62'::jsonb
      WHEN 'bot.strength.average' THEN '68'::jsonb
      WHEN 'bot.strength.strong' THEN '74'::jsonb
      WHEN 'bot.strength.veryStrong' THEN '80'::jsonb
      WHEN 'generator.potentialMean' THEN '70'::jsonb
      WHEN 'generator.potentialSd' THEN '7'::jsonb
      WHEN 'auction.basePrice' THEN jsonb_set("value", '{pivot}', '64'::jsonb)
      WHEN 'youth.initialSquad' THEN jsonb_set("value", '{averagePotential}', '68'::jsonb)
      WHEN 'youth.intakeQuality' THEN jsonb_set(
        jsonb_set("value", '{worst,averagePotential}', '62'::jsonb),
        '{best,averagePotential}',
        '75'::jsonb
      )
    END AS "new_value"
  FROM "settings"
  WHERE "key" IN (
    'bot.strength.veryWeak', 'bot.strength.weak', 'bot.strength.average', 'bot.strength.strong',
    'bot.strength.veryStrong', 'generator.potentialMean', 'generator.potentialSd',
    'auction.basePrice', 'youth.initialSquad', 'youth.intakeQuality'
  )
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
