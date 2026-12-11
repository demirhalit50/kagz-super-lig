CREATE TABLE "team_of_week_picks" (
	"week_key" text NOT NULL,
	"season" integer NOT NULL,
	"round" integer NOT NULL,
	"division" text,
	"slot" integer NOT NULL,
	"line" text NOT NULL,
	"position" text NOT NULL,
	"player_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"fixture_id" uuid NOT NULL,
	"player_name" text NOT NULL,
	"club_name" text NOT NULL,
	"rating" double precision NOT NULL,
	"goals" integer NOT NULL,
	"assists" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_of_week_picks_week_key_slot_pk" PRIMARY KEY("week_key","slot")
);
--> statement-breakpoint
ALTER TABLE "team_of_week_picks" ADD CONSTRAINT "team_of_week_picks_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_of_week_picks" ADD CONSTRAINT "team_of_week_picks_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_of_week_picks" ADD CONSTRAINT "team_of_week_picks_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_of_week_picks_player" ON "team_of_week_picks" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "team_of_week_picks_club" ON "team_of_week_picks" USING btree ("club_id");--> statement-breakpoint
CREATE INDEX "team_of_week_picks_season" ON "team_of_week_picks" USING btree ("season");