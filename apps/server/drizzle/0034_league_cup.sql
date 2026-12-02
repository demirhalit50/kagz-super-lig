CREATE TABLE "cup_rounds" (
	"season" integer NOT NULL,
	"position" integer NOT NULL,
	"key" text NOT NULL,
	"after_league_round" integer NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"draw_seed" text,
	"drawn_at" timestamp with time zone,
	"lucky_loser_club_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"bye_club_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	CONSTRAINT "cup_rounds_season_position_pk" PRIMARY KEY("season","position")
);
--> statement-breakpoint
CREATE TABLE "cup_ties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season" integer NOT NULL,
	"position" integer NOT NULL,
	"fixture_id" uuid NOT NULL,
	"neutral" boolean DEFAULT false NOT NULL,
	"underdog_club_id" uuid,
	"winner_club_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "fixtures_unique_pairing";--> statement-breakpoint
ALTER TABLE "fixtures" ADD COLUMN "competition" text DEFAULT 'league' NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "extra_time" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "penalties_home" integer;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "penalties_away" integer;--> statement-breakpoint
ALTER TABLE "cup_ties" ADD CONSTRAINT "cup_ties_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cup_ties" ADD CONSTRAINT "cup_ties_underdog_club_id_clubs_id_fk" FOREIGN KEY ("underdog_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cup_ties" ADD CONSTRAINT "cup_ties_winner_club_id_clubs_id_fk" FOREIGN KEY ("winner_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cup_ties_fixture" ON "cup_ties" USING btree ("fixture_id");--> statement-breakpoint
CREATE INDEX "cup_ties_round" ON "cup_ties" USING btree ("season","position");--> statement-breakpoint
CREATE UNIQUE INDEX "fixtures_unique_pairing" ON "fixtures" USING btree ("season","competition","round","home_club_id");