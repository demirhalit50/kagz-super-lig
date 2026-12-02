ALTER TABLE "players" ADD COLUMN "retires_after_season" integer;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "retired_season" integer;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "ended_at" timestamp with time zone;