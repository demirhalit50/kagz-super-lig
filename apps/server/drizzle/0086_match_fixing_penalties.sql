CREATE TABLE "match_fixing_bet_cancels" (
	"fixture_id" uuid PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_fixing_penalties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fixture_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"season" integer NOT NULL,
	"points" integer NOT NULL,
	"fine" bigint NOT NULL,
	"cancel_bets" boolean NOT NULL,
	"morale" boolean NOT NULL,
	"morale_matches" integer DEFAULT 0 NOT NULL,
	"morale_amount" double precision DEFAULT 0 NOT NULL,
	"announced" boolean NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_fixing_bet_cancels" ADD CONSTRAINT "match_fixing_bet_cancels_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_penalties" ADD CONSTRAINT "match_fixing_penalties_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_penalties" ADD CONSTRAINT "match_fixing_penalties_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_penalties" ADD CONSTRAINT "match_fixing_penalties_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_fixing_penalties_club" ON "match_fixing_penalties" USING btree ("club_id","created_at");