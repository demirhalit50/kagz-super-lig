ALTER TABLE "clubs" ADD COLUMN "youth_lineup" jsonb;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "youth_seeded_season" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "youth_intake_season" integer;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "youth_intake_season" integer;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "squad_moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "age_out_decision" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "pooled_by_club_id" uuid;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_pooled_by_club_id_clubs_id_fk" FOREIGN KEY ("pooled_by_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;