ALTER TYPE "public"."fixture_status" ADD VALUE 'live' BEFORE 'played';--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "live_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "live_speed_changes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "aftermath" jsonb;