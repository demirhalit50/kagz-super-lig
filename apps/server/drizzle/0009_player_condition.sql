ALTER TABLE "players" ADD COLUMN "condition" real DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "condition_at" timestamp with time zone;