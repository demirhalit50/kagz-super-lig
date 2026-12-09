-- Ara puanlar (GAME_DESIGN › Oyuncu modeli › Ara puanlar): özelliğin gizli ilerlemesi beşte birlik
-- adımlarla görünür (ekranda birer puan) ve maçta sayılır. Tam puanlar, MY ve PO değişmez.
-- 1) İlerlemesi henüz başlatılmamış özellikler rastgele bir noktadan başlar (günlük gelişimin ilk
--    çalışmada yaptığıyla aynı aralık); kayıtlı ilerleme olduğu gibi kalır.
UPDATE "players" SET "attribute_progress" = "fill"."progress" || "players"."attribute_progress"
FROM (
  SELECT "p"."id" AS "pid", jsonb_object_agg("kv"."key", round((random() * 0.999)::numeric, 4)::float8) AS "progress"
  FROM "players" "p"
  CROSS JOIN LATERAL jsonb_each("p"."attributes") AS "grp"
  CROSS JOIN LATERAL jsonb_each("grp"."value") AS "kv"
  GROUP BY "p"."id"
) AS "fill"
WHERE "players"."id" = "fill"."pid";--> statement-breakpoint
-- 2) Gelişim geçmişi artık görünen değeri (tam puan + ara puan) tutar. Eski kayıtlar tam puandır:
--    oyuncunun bugünkü ara puanı eklenir ki ok ve rapordaki farklar eski tam puan farklarıyla aynı
--    kalsın. 20 olan özelliğin ara puanı yoktur (bugün 20 ise de eklenmez); zaten ara puanlı bir
--    değere dokunulmaz. Hesap sunucudaki `visibleAttributes` ile aynıdır (float8; sunucu testi
--    karşılaştırır).
UPDATE "player_history" SET "attributes" = "calc"."attributes"
FROM (
  SELECT "g"."hid", jsonb_object_agg("g"."grp", "g"."vals") AS "attributes"
  FROM (
    SELECT "h"."id" AS "hid", "grp"."key" AS "grp",
      jsonb_object_agg(
        "kv"."key",
        CASE
          WHEN ("kv"."value")::float8 >= 20
            OR ("kv"."value")::float8 <> FLOOR(("kv"."value")::float8)
            OR ("p"."attributes" -> "grp"."key" ->> "kv"."key")::float8 >= 20
            THEN ("kv"."value")::float8
          ELSE round((("kv"."value")::float8 + LEAST(4, GREATEST(0, FLOOR(COALESCE(("p"."attribute_progress" ->> "kv"."key")::float8, 0) * 5))) / 5)::numeric, 1)::float8
        END
      ) AS "vals"
    FROM "player_history" "h"
    JOIN "players" "p" ON "p"."id" = "h"."player_id"
    CROSS JOIN LATERAL jsonb_each("h"."attributes") AS "grp"
    CROSS JOIN LATERAL jsonb_each("grp"."value") AS "kv"
    GROUP BY "h"."id", "grp"."key"
  ) AS "g"
  GROUP BY "g"."hid"
) AS "calc"
WHERE "player_history"."id" = "calc"."hid";
