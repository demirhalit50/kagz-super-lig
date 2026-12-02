CREATE TABLE "live_bets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"fixture_id" uuid NOT NULL,
	"market" text NOT NULL,
	"pick" text NOT NULL,
	"odds" double precision NOT NULL,
	"stake" integer NOT NULL,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"minute" integer NOT NULL,
	"score_home" integer NOT NULL,
	"score_away" integer NOT NULL,
	"after_seconds" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"payout" integer,
	"settled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "live_bets" ADD CONSTRAINT "live_bets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_bets" ADD CONSTRAINT "live_bets_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_bets_user_idx" ON "live_bets" USING btree ("user_id","placed_at");--> statement-breakpoint
CREATE INDEX "live_bets_open_idx" ON "live_bets" USING btree ("status","fixture_id");