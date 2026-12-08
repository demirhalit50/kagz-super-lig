CREATE TABLE "tournament_entries" (
	"tournament_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"selected" boolean,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tournament_entries_tournament_id_club_id_pk" PRIMARY KEY("tournament_id","club_id")
);
--> statement-breakpoint
CREATE TABLE "tournament_ties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tournament_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"slot" integer NOT NULL,
	"fixture_id" uuid NOT NULL,
	"winner_club_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tournaments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"entry_closes_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"cancel_reason" text,
	"seed" text NOT NULL,
	"seed_hash" text NOT NULL,
	"size" integer,
	"participant_club_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"champion_club_id" uuid,
	"runner_up_club_id" uuid,
	"drawn_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tournament_entries" ADD CONSTRAINT "tournament_entries_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_entries" ADD CONSTRAINT "tournament_entries_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_ties" ADD CONSTRAINT "tournament_ties_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_ties" ADD CONSTRAINT "tournament_ties_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_ties" ADD CONSTRAINT "tournament_ties_winner_club_id_clubs_id_fk" FOREIGN KEY ("winner_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_champion_club_id_clubs_id_fk" FOREIGN KEY ("champion_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_runner_up_club_id_clubs_id_fk" FOREIGN KEY ("runner_up_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_ties_fixture" ON "tournament_ties" USING btree ("fixture_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_ties_slot" ON "tournament_ties" USING btree ("tournament_id","round","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "tournaments_starts_at" ON "tournaments" USING btree ("starts_at");