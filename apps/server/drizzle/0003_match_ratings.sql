ALTER TABLE "match_events" ADD COLUMN "difficulty" integer;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "ratings" jsonb;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "player_of_the_match_id" text;