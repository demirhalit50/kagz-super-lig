ALTER TABLE "matches" ADD COLUMN "home_manager_user_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "away_manager_user_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_home_manager_user_id_users_id_fk" FOREIGN KEY ("home_manager_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_away_manager_user_id_users_id_fk" FOREIGN KEY ("away_manager_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Geçmiş maçlar (GAME_DESIGN › Menajer sayfası ve ikili geçmiş): sahiplik geçmişi tutulmadığı için
-- bugüne kadar oynanan maçlar kulübün şu anki sahibine yazılır. Bot ve sahipsiz kulüpte null kalır.
UPDATE "matches" SET "home_manager_user_id" = "clubs"."owner_user_id"
FROM "fixtures", "clubs"
WHERE "fixtures"."id" = "matches"."fixture_id" AND "clubs"."id" = "fixtures"."home_club_id";--> statement-breakpoint
UPDATE "matches" SET "away_manager_user_id" = "clubs"."owner_user_id"
FROM "fixtures", "clubs"
WHERE "fixtures"."id" = "matches"."fixture_id" AND "clubs"."id" = "fixtures"."away_club_id";
