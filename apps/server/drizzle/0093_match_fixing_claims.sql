CREATE TABLE "match_fixing_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fixture_id" uuid NOT NULL,
	"claimant_user_id" uuid NOT NULL,
	"claimant_club_id" uuid,
	"season" integer NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decision_note" text,
	"decider_user_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_fixing_claims" ADD CONSTRAINT "match_fixing_claims_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_claims" ADD CONSTRAINT "match_fixing_claims_claimant_user_id_users_id_fk" FOREIGN KEY ("claimant_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_claims" ADD CONSTRAINT "match_fixing_claims_claimant_club_id_clubs_id_fk" FOREIGN KEY ("claimant_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_claims" ADD CONSTRAINT "match_fixing_claims_decider_user_id_users_id_fk" FOREIGN KEY ("decider_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "match_fixing_claims_once" ON "match_fixing_claims" USING btree ("fixture_id","claimant_user_id");--> statement-breakpoint
CREATE INDEX "match_fixing_claims_claimant" ON "match_fixing_claims" USING btree ("claimant_user_id","season");