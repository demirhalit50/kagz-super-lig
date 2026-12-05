-- Kalkan kaldırıldı (kullanıcı isteği, 2026-12-05): trol savunması yalnızca ayna. Şu an açık olan
-- kalkanın jetonu, kalkanı alan menajere iade edilir (son kalkan alımı kadar); sonra sütun ve
-- kalkan ayarları silinir.
INSERT INTO "wallet_transactions" ("user_id", "kind", "amount", "ref_id", "dedupe_key", "at")
SELECT DISTINCT ON (d."club_id")
  w."user_id", 'purchase', -w."amount", 'defense-shield-refund', 'defense-refund:' || d."club_id", now()
FROM "club_defenses" d
JOIN "wallet_transactions" w
  ON w."ref_id" = 'defense-shield' AND w."dedupe_key" LIKE 'defense:' || d."club_id" || ':shield:%'
WHERE d."shield_until" > now() AND w."amount" < 0
ORDER BY d."club_id", w."at" DESC
ON CONFLICT ("dedupe_key") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "club_defenses" DROP COLUMN "shield_until";
--> statement-breakpoint
DELETE FROM "settings" WHERE "key" IN ('troll.shieldPrice', 'troll.shieldHours');
