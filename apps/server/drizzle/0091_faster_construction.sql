-- İnşaat süreleri kısaldı (kullanıcı kararı, 2026-12-09; GAME_DESIGN › Stadyum ve ekonomi): her
-- seviye 14 gün yerine 2., 3., 4., 5. seviye için 2, 3, 5, 7 gün (`facility.constructionDays`).
-- Süren inşaatlar da başladıkları andan yeni süre kadar sonra biter; süresi geçmişse sıradaki
-- tesis işinde (sayfa açılışı ya da maç günü işi) tamamlanır. Hiçbir inşaat uzamaz.
UPDATE "facilities"
SET "upgrade_completes_at" = LEAST(
  "upgrade_completes_at",
  "upgrade_started_at" + make_interval(days => CASE "level" WHEN 1 THEN 2 WHEN 2 THEN 3 WHEN 3 THEN 5 ELSE 7 END)
)
WHERE "upgrade_completes_at" IS NOT NULL AND "upgrade_started_at" IS NOT NULL;
