-- MY ağırlıkları maçtaki etkiye göre yeniden hesaplandı (motor 0.35.0; GAME_DESIGN › MY ağırlıkları).
-- Kayıtlı MY yeni ağırlıklarla yeniden hesaplanır. Gizli potansiyel aynı miktarda kayar: oyuncunun
-- gelişim payı (PO − MY) korunur, PO hiçbir zaman MY'nin altına inmez. Görünen özellikler ve maçtaki
-- güç değişmez. Hesap motorla birebir aynıdır (`computeCurrentAbility`: float8, yarım yukarı
-- yuvarlama); sunucu testi ikisini karşılaştırır. Ağırlık tablosu `POSITION_WEIGHTS` kopyasıdır.
CREATE TABLE "my_weights_0087" ("position" text NOT NULL, "grp" text NOT NULL, "key" text NOT NULL, "weight" integer NOT NULL);--> statement-breakpoint
INSERT INTO "my_weights_0087" ("position", "grp", "key", "weight") VALUES
    ('GK', 'goalkeeping', 'reflexes', 6),
    ('GK', 'goalkeeping', 'handling', 5),
    ('GK', 'goalkeeping', 'gkPositioning', 4),
    ('GK', 'goalkeeping', 'rushingOut', 3),
    ('GK', 'physical', 'agility', 3),
    ('GK', 'mental', 'decisions', 2),
    ('GK', 'mental', 'composure', 2),
    ('CB', 'mental', 'positioning', 5),
    ('CB', 'technical', 'heading', 5),
    ('CB', 'technical', 'tackling', 5),
    ('CB', 'physical', 'strength', 3),
    ('CB', 'physical', 'pace', 2),
    ('CB', 'mental', 'decisions', 2),
    ('CB', 'technical', 'passing', 2),
    ('LB', 'technical', 'tackling', 4),
    ('LB', 'mental', 'positioning', 4),
    ('LB', 'physical', 'pace', 3),
    ('LB', 'technical', 'passing', 3),
    ('LB', 'technical', 'heading', 2),
    ('LB', 'technical', 'crossing', 2),
    ('LB', 'physical', 'stamina', 2),
    ('LB', 'mental', 'decisions', 2),
    ('LB', 'mental', 'vision', 2),
    ('RB', 'technical', 'tackling', 4),
    ('RB', 'mental', 'positioning', 4),
    ('RB', 'physical', 'pace', 3),
    ('RB', 'technical', 'passing', 3),
    ('RB', 'technical', 'heading', 2),
    ('RB', 'technical', 'crossing', 2),
    ('RB', 'physical', 'stamina', 2),
    ('RB', 'mental', 'decisions', 2),
    ('RB', 'mental', 'vision', 2),
    ('DM', 'technical', 'tackling', 5),
    ('DM', 'mental', 'positioning', 4),
    ('DM', 'mental', 'decisions', 3),
    ('DM', 'technical', 'passing', 3),
    ('DM', 'mental', 'workRate', 2),
    ('DM', 'technical', 'heading', 2),
    ('DM', 'physical', 'stamina', 2),
    ('DM', 'physical', 'strength', 2),
    ('DM', 'physical', 'pace', 2),
    ('CM', 'technical', 'passing', 4),
    ('CM', 'technical', 'tackling', 3),
    ('CM', 'mental', 'decisions', 3),
    ('CM', 'mental', 'vision', 2),
    ('CM', 'technical', 'firstTouch', 2),
    ('CM', 'technical', 'heading', 2),
    ('CM', 'mental', 'positioning', 2),
    ('CM', 'mental', 'workRate', 2),
    ('CM', 'physical', 'pace', 2),
    ('CM', 'technical', 'shooting', 2),
    ('AM', 'technical', 'passing', 4),
    ('AM', 'technical', 'dribbling', 3),
    ('AM', 'technical', 'shooting', 3),
    ('AM', 'mental', 'vision', 3),
    ('AM', 'mental', 'composure', 2),
    ('AM', 'mental', 'decisions', 2),
    ('AM', 'technical', 'tackling', 2),
    ('AM', 'physical', 'pace', 2),
    ('AM', 'technical', 'firstTouch', 2),
    ('AM', 'technical', 'heading', 2),
    ('LM', 'technical', 'passing', 5),
    ('LM', 'physical', 'pace', 4),
    ('LM', 'technical', 'crossing', 4),
    ('LM', 'technical', 'dribbling', 3),
    ('LM', 'technical', 'tackling', 2),
    ('LM', 'mental', 'workRate', 2),
    ('LM', 'mental', 'positioning', 2),
    ('LM', 'technical', 'heading', 2),
    ('RM', 'technical', 'passing', 5),
    ('RM', 'physical', 'pace', 4),
    ('RM', 'technical', 'crossing', 4),
    ('RM', 'technical', 'dribbling', 3),
    ('RM', 'technical', 'tackling', 2),
    ('RM', 'mental', 'workRate', 2),
    ('RM', 'mental', 'positioning', 2),
    ('RM', 'technical', 'heading', 2),
    ('LW', 'physical', 'pace', 5),
    ('LW', 'technical', 'dribbling', 5),
    ('LW', 'technical', 'shooting', 3),
    ('LW', 'technical', 'firstTouch', 3),
    ('LW', 'mental', 'composure', 2),
    ('LW', 'technical', 'passing', 2),
    ('LW', 'technical', 'crossing', 2),
    ('LW', 'physical', 'agility', 2),
    ('RW', 'physical', 'pace', 5),
    ('RW', 'technical', 'dribbling', 5),
    ('RW', 'technical', 'shooting', 3),
    ('RW', 'technical', 'firstTouch', 3),
    ('RW', 'mental', 'composure', 2),
    ('RW', 'technical', 'passing', 2),
    ('RW', 'technical', 'crossing', 2),
    ('RW', 'physical', 'agility', 2),
    ('ST', 'technical', 'heading', 4),
    ('ST', 'technical', 'shooting', 4),
    ('ST', 'mental', 'composure', 3),
    ('ST', 'mental', 'positioning', 3),
    ('ST', 'physical', 'pace', 3),
    ('ST', 'physical', 'strength', 2),
    ('ST', 'technical', 'firstTouch', 2),
    ('ST', 'technical', 'dribbling', 2);--> statement-breakpoint
UPDATE "players" SET
  "potential" = GREATEST("calc"."my", LEAST(100, "players"."potential" + "calc"."my" - "players"."current_ability")),
  "current_ability" = "calc"."my"
FROM (
  SELECT "p"."id" AS "pid", GREATEST(1, LEAST(100, FLOOR((((SUM(("p"."attributes" -> "w"."grp" ->> "w"."key")::float8 * "w"."weight") / SUM("w"."weight")::float8) - 1) / 19) * 99 + 1 + 0.5::float8)))::int AS "my"
  FROM "players" "p" JOIN "my_weights_0087" "w" ON "w"."position" = "p"."position"
  GROUP BY "p"."id"
) AS "calc"
WHERE "players"."id" = "calc"."pid";--> statement-breakpoint
-- Gelişim geçmişi (grafik): eski kayıtlar da yeni ağırlıklarla, oyuncunun bugünkü mevkisine göre.
UPDATE "player_history" SET "current_ability" = "calc"."my"
FROM (
  SELECT "h"."id" AS "hid", GREATEST(1, LEAST(100, FLOOR((((SUM(("h"."attributes" -> "w"."grp" ->> "w"."key")::float8 * "w"."weight") / SUM("w"."weight")::float8) - 1) / 19) * 99 + 1 + 0.5::float8)))::int AS "my"
  FROM "player_history" "h"
  JOIN "players" "p" ON "p"."id" = "h"."player_id"
  JOIN "my_weights_0087" "w" ON "w"."position" = "p"."position"
  GROUP BY "h"."id"
) AS "calc"
WHERE "player_history"."id" = "calc"."hid";--> statement-breakpoint
DROP TABLE "my_weights_0087";
