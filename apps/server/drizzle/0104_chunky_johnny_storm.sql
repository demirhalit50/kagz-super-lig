CREATE TABLE "youth_prospects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"week" text NOT NULL,
	"weekly" boolean NOT NULL,
	"slot" integer NOT NULL,
	"data" jsonb NOT NULL,
	"range_seed" uuid DEFAULT gen_random_uuid() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "youth_week" text;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "youth_week_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "youth_weekly" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "youth_prospects" ADD CONSTRAINT "youth_prospects_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "youth_prospects_club" ON "youth_prospects" USING btree ("club_id");