ALTER TABLE "players" ADD COLUMN "injured_matches" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "suspended_matches" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "yellow_cards" integer DEFAULT 0 NOT NULL;