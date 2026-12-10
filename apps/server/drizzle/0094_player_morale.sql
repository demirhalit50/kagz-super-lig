ALTER TABLE "players" ADD COLUMN "morale" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "morale_reasons" jsonb;