CREATE TABLE "youth_matches" (
	"fixture_id" uuid PRIMARY KEY NOT NULL,
	"home_score" integer NOT NULL,
	"away_score" integer NOT NULL,
	"scorers" jsonb NOT NULL,
	"minutes" jsonb NOT NULL,
	"played_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "youth_training_focus" text DEFAULT 'balanced' NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "youth_training_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "youth_matches" ADD CONSTRAINT "youth_matches_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;