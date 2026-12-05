CREATE TABLE "development_days" (
	"season" integer NOT NULL,
	"day" date NOT NULL,
	"scale" double precision NOT NULL,
	"players" integer NOT NULL,
	"ran_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "development_days_season_day_pk" PRIMARY KEY("season","day")
);
--> statement-breakpoint
ALTER TABLE "player_history" ADD COLUMN "day" date;