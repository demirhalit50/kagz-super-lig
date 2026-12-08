CREATE TABLE "playing_time_requests" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"club_id" uuid NOT NULL,
	"fixture_id" uuid NOT NULL,
	"since" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "playing_time_requests" ADD CONSTRAINT "playing_time_requests_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playing_time_requests" ADD CONSTRAINT "playing_time_requests_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playing_time_requests" ADD CONSTRAINT "playing_time_requests_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "playing_time_requests_club_idx" ON "playing_time_requests" USING btree ("club_id");