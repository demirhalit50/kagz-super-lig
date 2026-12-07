-- Kişilik: "standard" eklenir ve mevcut oyuncular yeni orana göre dağıtılır (kullanıcı isteği,
-- 2026-12-07; GAME_DESIGN › Kişilik). ADD VALUE ile eklenen değer aynı işlemde kullanılamadığı
-- (migration'lar tek işlemde koşar) için tür yeniden kurulur.
ALTER TABLE "players" ALTER COLUMN "personality" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."personality";--> statement-breakpoint
CREATE TYPE "public"."personality" AS ENUM('standard', 'ambitious', 'lazy', 'professional', 'mediaDarling');--> statement-breakpoint
-- Oyuncuya bağlı sabit kura (id'nin özetinden 0–99): standart %60, profesyonel %15, hırslı %10,
-- medya düşkünü %8, tembel %7.
UPDATE "players" SET "personality" = CASE
    WHEN "roll"."k" < 60 THEN 'standard'
    WHEN "roll"."k" < 75 THEN 'professional'
    WHEN "roll"."k" < 85 THEN 'ambitious'
    WHEN "roll"."k" < 93 THEN 'mediaDarling'
    ELSE 'lazy'
  END
FROM (
  SELECT "id" AS "pid", ((hashtext("id"::text || ':personality') % 100) + 100) % 100 AS "k"
  FROM "players"
) AS "roll"
WHERE "players"."id" = "roll"."pid";--> statement-breakpoint
ALTER TABLE "players" ALTER COLUMN "personality" SET DATA TYPE "public"."personality" USING "personality"::"public"."personality";
