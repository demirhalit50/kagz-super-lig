ALTER TYPE "public"."fixture_status" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TABLE "fixtures" ADD COLUMN "forfeit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "cancelled_at" timestamp with time zone;