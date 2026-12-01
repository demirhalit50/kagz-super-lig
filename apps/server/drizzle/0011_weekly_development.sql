CREATE TABLE "development_runs" (
	"season" integer NOT NULL,
	"week" integer NOT NULL,
	"players" integer NOT NULL,
	"ran_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "development_runs_season_week_pk" PRIMARY KEY("season","week")
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "training_focus" text DEFAULT 'balanced' NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "training_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "attribute_progress" jsonb DEFAULT '{}'::jsonb NOT NULL;